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
  window.accounts=accounts;window.plans={'':accounts.chatgpt||{signed:false}};window.next='b@example.org';
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:accounts.claude.installed,codex:accounts.codex.installed,accounts,plans};
    if(cmd==='tutor_cancel'){cancelled.push(data.id);held[data.id]?.({code:'cancelled',message:'Stopped.'});return null}
    if(cmd==='tutor_connect'){
      const {op,provider,id,account=''}=data.request;
      if(op==='local')return local;
      steps.push(op+' '+(provider||'')+account+(data.request.other?' other':''));
      if(fail[op]==='wait')return new Promise((_,no)=>{held[id]=no;data.onEvent.onmessage({url:'https://auth.openai.com/oauth?x=1'})});
      if(fail[op])throw {code:'failed',message:fail[op]};
      if(op==='router')return {saved:true};
      if(op==='logout'){plans[account]={signed:false};return {confirmed:window.reached!==false}}
      if(provider==='chatgpt'){
        const had=Object.keys(plans).find((x)=>plans[x].email===next)??account;
        plans[had]={signed:true,email:next};return {signed:true,saved:true,account:had}}
      accounts[provider]={installed:true,signed:op==='login',plan:'plus'};
      return accounts[provider]}
    if(cmd==='tutor'){const q=data.request;asked.push(q);if(fail.tutor)throw fail.tutor;
      const own=fail[q.provider+(q.account||'')];if(own){if(q.stream)data.onEvent.onmessage({text:'Half an ans'});throw own}return {answer:'Hello!',usage:{input:1,output:1}}}
    if(cmd==='open_link'){(window.opened??=[]).push(data.url);return null}
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    return null}}};
})"""
NONE = "{claude:{installed:false,signed:false},codex:{installed:false,signed:false},chatgpt:{signed:false}}"
# It says that it is a Mac, but with a touch screen.
IPAD = """Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 });
Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)' });
"""
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    errors = []

    def page(accounts, used=None, device="", **options):
        p = browser.new_context(reduced_motion="reduce", **options).new_page()
        p.set_default_timeout(30000)
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.add_init_script(device + DESKTOP + f"({accounts})")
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
    # Signing out.
    p.evaluate("courseTutor.configure()")
    assert p.locator("#connectAIs .chain").count() == 0
    p.click("text=Sign out")
    p.wait_for_selector("text=Continue with ChatGPT")
    assert not p.evaluate("Tutor.ready()") and p.locator("[data-way=chatgpt] .state").count() == 0

    # Several accounts. The newest comes first, and they can change places.
    order = "courseTutor.all().map(c => c.provider + (c.account || ''))"
    p = page("{claude:{installed:true,signed:true},codex:{installed:false,signed:false},chatgpt:{signed:true,email:'a@example.org'}}", viewport={"width": 1000, "height": 900})
    p.wait_for_function("Tutor.settled() && Tutor.ready()")
    p.evaluate("courseTutor.configure()")
    p.click("text=Add another account")
    p.wait_for_selector("[data-way=chatgpt].done")
    assert p.evaluate("steps.at(-1)") == "login chatgpt2 other" and p.evaluate("asked.at(-1).account") == "2"
    assert p.evaluate(order) == ["chatgpt2", "chatgpt"]
    items = "[...document.querySelectorAll('.chain li strong')].map(e => e.innerText.replace(/\\s+/g, ' '))"
    assert p.evaluate(items) == ["ChatGPT (b@example.org) In use", "ChatGPT (a@example.org)"], p.evaluate(items)
    shot(p, "accounts")
    p.click(".chain li:last-child [aria-label='Ask ChatGPT (a@example.org) earlier']")
    assert p.evaluate(order) == ["chatgpt", "chatgpt2"]
    # The same account once more does not count twice.
    p.click("text=Add another account")
    p.wait_for_selector("[data-way=chatgpt].done:has-text('already had this account')")
    assert p.evaluate(order) == ["chatgpt", "chatgpt2"]
    # A program can be a backup right away. A failed try changes nothing.
    p.click("#connectAIs summary")
    p.evaluate("fail.claude = {code:'limit',message:''}")
    p.click("[data-way=claude] button:text-is('As a backup')")
    p.wait_for_selector("[data-way=claude] .state.failed")
    assert p.evaluate(order) == ["chatgpt", "chatgpt2"]
    p.evaluate("delete fail.claude")
    p.click("[data-way=claude] button:text-is('Sign in again')")
    p.wait_for_selector("[data-way=claude].done:has-text('takes over when')")
    assert p.evaluate(order) == ["chatgpt", "chatgpt2", "claude"]
    p.click(".way.done .primary")
    p.reload()
    p.evaluate("plans = {'':{signed:true,email:'a@example.org'},2:{signed:true,email:'b@example.org'}}; Tutor.look()")
    p.wait_for_function("Tutor.settled() && Tutor.ready()")
    assert p.evaluate(order) == ["chatgpt", "chatgpt2", "claude"]

    # The first has reached its limit in the middle of an answer. The next one
    # answers from the start, the learner hears about it once, and nobody asks again.
    ask = "async (more) => { let text = ''; const r = await Tutor.ask({prompt:'x', onText: (t) => (text += t), onRepair: () => (text = ''), ...more}); return [r.answer, text] }"
    p.evaluate("asked.length = 0; fail.chatgpt = {code:'limit',message:''}")
    assert p.evaluate(ask, {}) == ["Hello!", ""]
    assert p.evaluate("asked.map(q => q.provider + (q.account || ''))") == ["chatgpt", "chatgpt2"]
    assert p.inner_text("#toasts div").startswith("ChatGPT (a@example.org) has reached its usage limit for now. ChatGPT (b@example.org) takes over.")
    p.evaluate(ask, {})
    assert p.evaluate("asked.length") == 3 and p.locator("#toasts > div").count() == 1
    # The second is signed out, so Claude is next. Its model fits Claude.
    p.evaluate("fail.chatgpt2 = {code:'login',message:''}")
    p.evaluate(ask, {})
    assert p.evaluate("[asked.at(-1).provider, asked.at(-1).model, asked.at(-1).account]") == ["claude", "sonnet", None]
    p.evaluate("courseTutor.configure()")
    assert "Has reached its limit. Pip asks it again at" in p.inner_text(".chain li:nth-child(1)")
    assert "The sign-in has ended." in p.inner_text(".chain li:nth-child(2)") and "In use" in p.inner_text(".chain li:nth-child(3)")
    shot(p, "chain")
    p.set_viewport_size({"width": 360, "height": 800})
    assert p.evaluate("document.querySelector('#connectAIs').scrollWidth <= document.querySelector('#connectAIs').clientWidth")
    shot(p, "chain-phone")
    p.set_viewport_size({"width": 1000, "height": 900})
    p.evaluate("delete fail.chatgpt2")
    p.click(".chain li:nth-child(2) button:text-is('Sign in again')")
    p.wait_for_selector("[data-way=chatgpt].done")
    assert p.evaluate("steps.at(-1)") == "login chatgpt2" and p.evaluate(order) == ["chatgpt", "chatgpt2", "claude"]
    assert "In use" in p.inner_text(".chain li:nth-child(2)")
    p.click(".chain li:nth-child(3) button:text-is('Remove')")
    p.click(".chain li:nth-child(2) button:text-is('Sign out')")
    p.wait_for_function("!document.querySelector('.chain')")
    assert p.evaluate(order) == ["chatgpt"] and p.evaluate("steps.at(-1)") == "logout chatgpt2"
    p.click("#connectAIs [aria-label=Close]")
    # Nobody is left, so the learner hears why.
    p.evaluate("Tutor.ask({prompt:'x'}).catch((e) => (window.why = Tutor.explainError(e)))")
    p.wait_for_function("window.why === 'ChatGPT has reached its usage limit for now.'")
    # What costs money is never a backup unless somebody says so.
    p.evaluate("delete fail.chatgpt; courseTutor.configure()")
    p.click("[data-way=router] button:text-is('Open OpenRouter')")
    p.wait_for_selector("[data-way=router].done")
    assert p.evaluate(order) == ["router", "chatgpt"]
    p.click(".chain li:last-child button.icon")
    assert p.evaluate(order) == ["chatgpt", "router"] and "Costs money" in p.inner_text(".chain li:last-child")
    p.click(".chain li:last-child button:text-is('Remove')")
    p.click("[data-way=router] button:text-is('Open OpenRouter')")
    p.wait_for_selector("[data-way=router].done")
    p.click(".chain li:last-child button:text-is('Sign out')")
    p.wait_for_function("!document.querySelector('.chain')")
    p.click("[data-way=chatgpt] button:text-is('Continue with ChatGPT')")
    p.wait_for_selector("[data-way=chatgpt].done")
    assert p.evaluate(order) == ["chatgpt"]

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

    # An iPad starts no programs, but it can sign in with a ChatGPT plan.
    p = page(NONE, device=IPAD, viewport={"width": 1024, "height": 1366})
    p.wait_for_function("Tutor.settled()")
    p.evaluate("courseTutor.configure()")
    assert p.evaluate("[...document.querySelectorAll('#connectAIs [data-way]')].map(e => e.dataset.way)") == ["chatgpt", "router", "api"]
    assert p.is_visible("[data-way=api]") and "Codex" not in p.inner_text("#connectAIs")
    shot(p, "ipad")
    p.evaluate("fail.login = 'No.'")
    p.click("text=Continue with ChatGPT")
    p.wait_for_selector("[data-way=chatgpt] .state.failed")
    assert p.locator("[data-way=codex]").count() == 0
    p.evaluate("delete fail.login")
    p.click("text=Continue with ChatGPT")
    p.wait_for_selector("[data-way=chatgpt].done")
    assert p.evaluate(config)[0] == "chatgpt" and p.evaluate("Tutor.ready()")
    p.click(".way.done button:text-is('Go on')")
    # The form knows it as well. Only the programs cannot be chosen.
    p.evaluate("courseTutor.settings()")
    assert p.evaluate("[...document.querySelectorAll('#tutor option:disabled')].map(o => o.value).sort()") == ["claude", "codex"]
    assert not errors, errors
    browser.close()
print("Connect passed")
