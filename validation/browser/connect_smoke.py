"""Connecting an AI: use, sign in, install, pay as you go, a local model, stopping and failures."""
import english
import os
import shutil
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
URL, SHOTS = f"http://127.0.0.1:{server.server_port}/", os.environ.get("SHOTS")
DESKTOP = """(accounts=>{
  window.asked=[];window.steps=[];window.cancelled=[];window.fail={};window.local=[];window.held={};
  window.accounts=accounts;
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:accounts.claude.installed,codex:accounts.codex.installed,accounts};
    if(cmd==='tutor_cancel'){cancelled.push(data.id);held[data.id]?.({code:'cancelled',message:'Stopped.'});return null}
    if(cmd==='tutor_connect'){
      const {op,provider,id}=data.request;
      if(op==='local')return local;
      steps.push(op+' '+(provider||'')+(data.request.other?' other':''));
      if(fail[op]==='wait')return new Promise((_,no)=>{held[id]=no;data.onEvent.onmessage({url:'https://auth.openai.com/oauth?x=1'})});
      if(fail[op])throw {code:'failed',message:fail[op]};
      if(op==='router')return {saved:true};
      if(op==='logout'){accounts.chatgpt={signed:false};return {confirmed:window.reached!==false}}
      if(provider==='chatgpt'){accounts.chatgpt={signed:true,email:'b@example.org'};return {signed:true,saved:true}}
      accounts[provider]={installed:true,signed:op==='login',plan:'plus'};
      return accounts[provider]}
    if(cmd==='tutor'){asked.push(data.request);if(fail.tutor)throw fail.tutor;return {answer:'Hello!',usage:{input:1,output:1}}}
    if(cmd==='open_link'){(window.opened??=[]).push(data.url);return null}
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    return null}}};
})"""
NONE = "{claude:{installed:false,signed:false},codex:{installed:false,signed:false},chatgpt:{signed:false}}"
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    errors = []

    def page(accounts, used=None, **options):
        p = browser.new_context(reduced_motion="reduce", **options).new_page()
        p.set_default_timeout(30000)
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.add_init_script(DESKTOP + f"({accounts})")
        if used:
            p.add_init_script("localStorage['lemmahop-usage-1']??=JSON.stringify({%s:{calls:3,tokens:0,priced:0,cost:0,measured:0}})" % used)
        p.goto(URL)
        return p

    def shot(p, name):
        if SHOTS:
            p.wait_for_timeout(250)
            p.screenshot(path=f"{SHOTS}/connect-{name}.png")

    config = "(() => { const { provider, url, model, useSaved } = courseTutor.config(); return [provider, url, model, useSaved] })()"

    # A new learner gets the app's own way, even with other programs on the computer.
    CLAUDE = "{claude:{installed:true,signed:true,plan:'max',email:'a@example.org'},codex:{installed:true,signed:%s},chatgpt:{signed:false}}"
    p = page(CLAUDE % "true", viewport={"width": 1000, "height": 820})
    p.wait_for_function("Tutor.settled()")
    assert not p.evaluate("Tutor.ready()")
    p.evaluate("courseTutor.configure()")
    assert p.evaluate("[...document.querySelectorAll('#connectAIs [data-way]')].map(e => e.dataset.way)") == ["chatgpt", "router", "claude", "codex", "api"]
    assert p.locator("#connectAIs .primary").all_inner_texts() == ["Continue with ChatGPT"]
    assert p.is_hidden("[data-way=claude]") and p.is_hidden("[data-way=codex]") and p.is_hidden("[data-way=api]")
    shot(p, "first")
    # The others are one click away and stay open while something happens there.
    p.click("#connectAIs summary")
    shot(p, "others")
    p.click("text=Use Claude")
    p.wait_for_selector("[data-way=claude].done")
    assert p.is_visible("[data-way=claude].done") and p.evaluate(config)[0] == "claude"
    p.click(".way.done button:text-is('Go on')")
    p.reload()
    p.wait_for_function("Tutor.settled()")
    assert p.evaluate("Tutor.ready()") and p.evaluate(config)[0] == "claude"

    # Whoever already worked with a program that the app once picked keeps it.
    p = page(CLAUDE % "false", used="claude")
    p.wait_for_function("Tutor.settled()")
    assert p.evaluate("Tutor.ready()") and p.evaluate(config)[0] == "claude" and p.locator("#connectAIs").count() == 0
    p.evaluate("courseTutor.configure()")
    assert "Signed in with your Max plan as a@example.org" in p.inner_text("[data-way=claude]")
    assert "In use" in p.inner_text("[data-way=claude]")
    # It is at the top, and the way through Codex is only for those who need it.
    assert p.get_attribute("#connectAIs [data-way]", "data-way") == "claude" and p.is_visible("[data-way=claude]")
    assert p.is_hidden("[data-way=codex]") and "Nothing to install" in p.inner_text("[data-way=chatgpt]")
    shot(p, "signed")
    # A failed attempt with another one leaves the first in use.
    p.evaluate("fail.tutor = {code:'limit',message:''}")
    p.click("[data-way=router] button")
    p.wait_for_selector("[data-way=router] .state.failed")
    assert p.evaluate("Tutor.ready()") and p.evaluate(config)[0] == "claude"

    # The same with Codex.
    p = page("{claude:{installed:true,signed:false},codex:{installed:true,signed:true}}", used="codex")
    p.wait_for_function("Tutor.settled()")
    assert p.evaluate(config)[0] == "codex" and p.evaluate("Tutor.ready()")

    # A ChatGPT plan, with nothing on this computer. The browser asks, then it works.
    p = page(NONE, viewport={"width": 1000, "height": 820})
    p.wait_for_function("Tutor.settled()")
    p.evaluate("fail.login = 'wait'; courseTutor.configure()")
    assert "primary" in p.get_attribute("[data-way=chatgpt] button", "class")
    p.click("text=Continue with ChatGPT")
    p.wait_for_selector("text=Nothing opened?")
    # Whoever gets no further finds the other way right below.
    assert "through Codex" in p.inner_text("[data-way=codex]")
    shot(p, "chatgpt-waiting")
    p.click("[data-way=chatgpt] button:text-is('Stop')")
    p.evaluate("""fail.login = 'OpenAI does not let Lemmahop use this account.'""")
    p.click("text=Continue with ChatGPT")
    p.wait_for_selector("[data-way=chatgpt] .state.failed:has-text('does not let')")
    p.evaluate("delete fail.login")
    p.click("text=Continue with ChatGPT")
    p.wait_for_selector("[data-way=chatgpt].done")
    assert p.evaluate("Tutor.ready()") and p.evaluate(config) == ["chatgpt", "", "", False]
    assert "b@example.org" in p.inner_text(".way.done") and "your ChatGPT plan" in p.inner_text(".way.done")
    shot(p, "chatgpt")
    # The page of OpenAI opens in the browser and never in the window of the app.
    p.click("#connectAIs a:text-is('Manage usage')")
    assert p.evaluate("opened") == ["https://chatgpt.com/settings/usage"] and len(p.context.pages) == 1
    # Replies with data get the schema as such, and a full plan leads to its page.
    p.evaluate("Tutor.ask({prompt:'x', schema:{type:'object'}})")
    assert p.evaluate("asked.at(-1).schema") == {"type": "object"} and "Schema" not in p.evaluate("asked.at(-1).prompt")
    p.click(".way.done .primary")
    p.evaluate("fail.tutor = {code:'limit',message:''}; Tutor.ask({prompt:'x'}).catch(() => {})")
    p.click("#toasts button:text-is('Manage usage')")
    assert p.evaluate("opened.length") == 2
    # Signed in and still refused. The page says why and offers to sign in again.
    p.evaluate("fail.tutor = {code:'refused',message:'x',said:'Not today. (400)'}; courseTutor.configure()")
    p.click("[data-way=chatgpt] button:text-is('Try it')")
    p.wait_for_selector("[data-way=chatgpt] .state.failed:has-text('ChatGPT refused the request: “Not today. (400)”')")
    p.evaluate("delete fail.tutor")
    p.click("[data-way=chatgpt] button:text-is('Sign in again')")
    p.wait_for_selector("[data-way=chatgpt].done")
    assert p.evaluate("steps.at(-1)") == "login chatgpt"
    p.click(".way.done .primary")
    # Another account, and signing out.
    p.evaluate("delete fail.tutor; courseTutor.configure()")
    p.click("text=Another account")
    p.wait_for_selector("[data-way=chatgpt].done")
    assert p.evaluate("steps.at(-1)") == "login chatgpt other"
    p.click("text=Sign out")
    p.wait_for_selector("text=Continue with ChatGPT")
    assert not p.evaluate("Tutor.ready()") and p.locator("[data-way=chatgpt] .state").count() == 0

    # Nothing here. The first plan leads to the page, and afterwards the plan goes on.
    p = page(NONE, viewport={"width": 1000, "height": 820})
    p.wait_for_function("Tutor.settled()")
    assert not p.evaluate("Tutor.ready()")
    p.evaluate("window.back = 0; courseTutor.configure(() => back++)")
    shot(p, "empty")
    p.click("#connectAIs summary")
    p.click("[data-way=claude] button:text-is('Install and sign in')")
    p.wait_for_selector("[data-way=claude].done")
    assert p.evaluate("steps") == ["install claude", "login claude"]
    assert p.evaluate("asked.length") == 1 and "Pip is ready" in p.inner_text(".way.done")
    shot(p, "done")
    p.click(".way.done button:text-is('Go on')")
    p.wait_for_function("back === 1 && Tutor.ready()")
    assert p.is_hidden("#connectAIs")
    assert p.evaluate(config)[0] == "claude"

    # Pay as you go. The key is in the keyring and never in the page.
    p.evaluate("courseTutor.configure()")
    p.click("[data-way=router] button")
    p.wait_for_selector("[data-way=router].done")
    assert p.evaluate(config) == ["router", "", "anthropic/claude-sonnet-5.6", True]
    p.keyboard.press("Escape")
    assert "router" in p.evaluate("localStorage.getItem('lemmahop-studio-1')")

    # A model on this computer.
    p.evaluate("local = [{name:'Ollama',url:'http://127.0.0.1:11434/v1/chat/completions',models:['small','big']}]; courseTutor.configure()")
    p.select_option("[data-way=local] select", "big")
    p.click("[data-way=local] button")
    p.wait_for_selector("[data-way=local].done")
    assert p.evaluate(config) == ["api", "http://127.0.0.1:11434/v1/chat/completions", "big", False]
    p.click(".way.done .primary")

    # Stopping, a page that does not open, and an installer that fails. Codex is
    # there for an account that could not be connected directly.
    p = page(NONE.replace("codex:{installed:false", "codex:{installed:true"), viewport={"width": 390, "height": 844})
    p.evaluate("fail.login = 'No.'; courseTutor.configure()")
    p.click("text=Continue with ChatGPT")
    p.evaluate("fail.login = 'wait'")
    p.click("[data-way=codex] button:text-is('Sign in')")
    p.wait_for_selector("text=Nothing opened?")
    shot(p, "waiting")
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
    p.click("[data-way=codex] button:text-is('Stop')")
    assert p.evaluate("cancelled.length") == 1 and p.locator(".way .state").count() == 0
    p.evaluate("fail.login = 'No.'")
    p.click("[data-way=codex] button:text-is('Sign in')")
    assert "terminal" in p.inner_text("[data-way=codex] .state.failed")
    p.evaluate("fail.install = 'The installer did not finish.'")
    p.click("#connectAIs summary")
    p.click("[data-way=claude] button")
    p.wait_for_selector("text=Other ways to install it")
    # Closing the page in the middle of something stops it.
    p.evaluate("fail.login = 'wait'")
    p.click("[data-way=codex] button:text-is('Sign in')")
    p.wait_for_selector("text=Nothing opened?")
    p.click("#connectAIs [aria-label=Close]")
    p.wait_for_function("cancelled.length === 2")
    # The form with keys and addresses is one step away.
    p.evaluate("courseTutor.configure(() => window.formClosed = true)")
    p.click("#connectAIs summary")
    p.click("text=Enter it yourself")
    assert p.is_hidden("#connectAIs") and p.is_visible("#settings")
    p.click("#applySettings")
    p.wait_for_function("window.formClosed")

    # Whoever uses their own server sees it as the one in use.
    p.evaluate("courseTutor.choose({provider:'api',url:'https://ai.example.org/v1/chat/completions',model:'m',key:'k'}); courseTutor.configure()")
    assert "In use" in p.inner_text("[data-way=api]") and p.is_visible("[data-way=api] button:text-is('Change')")
    p.click("#connectAIs [aria-label=Close]")

    # Signed out in the meantime: one tap leads back here.
    p = page("{claude:{installed:true,signed:true},codex:{installed:false,signed:false}}", used="claude")
    p.wait_for_function("Tutor.settled()")
    p.evaluate("fail.tutor = {code:'login',message:''}; Tutor.ask({prompt:'x'}).catch(() => {})")
    p.click("#toasts button:text-is('Connect again')")
    assert p.is_visible("#connectAIs")
    assert not errors, errors
    browser.close()
print("Connect passed")
