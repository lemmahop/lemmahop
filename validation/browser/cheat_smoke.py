"""The cheat sheet: Pip writes what is missing, the learner changes it, and it prints as a page of its own."""
import english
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
TUTOR = """(()=>{
  if(window.origin==='null')return;
  window.asked=[];window.fail=false;
  if(!localStorage.getItem('lemmahop-studio-1'))localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    if(cmd!=='tutor')return null;
    if(!data.request.system.startsWith('You write the cheat sheet'))throw {code:'failed',message:'Not today'};
    asked.push(data.request);
    if(fail)throw {code:'limit',message:'Used up'};
    const x={entries:JSON.parse(data.request.prompt.split('\\n')[1]).ideas.map((i)=>({n:i.n,idea:'Lines about **'+i.lesson+'**.',
      formula:i.n===1?'$E = m c^2$, with $m$ in kg':'',code:'print(1)',watch:i.missed?'Mind this: '+i.missed:''}))};
    return {answer:JSON.stringify(x),data:x,usage:{input:1,output:1}}}}};
})()"""
COURSE = """() => {
  const lesson = (id, more = []) => ({ ...structuredClone(Courses.bundled('chance')).areas[0].lessons[0], id, name: 'Idea ' + id, can: 'use ' + id, concept: 'Idea ' + id, requires: [], cards: [],
      steps: [{ type: 'text', text: 'Taught in ' + id + '.' }, ...more] }),
    task = { type: 'check', kind: 'code', prompt: 'Write it.', why: 'So it is.', starter: 'def f():\\n    ...', solution: 'def f():\\n    return 1', tests: [{ call: 'f()', want: '1' }, { call: 'f() + 1', want: '2' }] };
  Courses.add({ id: 'x', name: 'X', pages: [], done: ['a', 'b'],
    evidence: { b: [{ time: 1, type: 'quiz', result: false, confusion: 'Thinks that b is c' }] },
    areas: [{ source: 'p', name: 'First', biome: 'alpine', lessons: [lesson('a'), lesson('b', [task])] }, { source: 'q', name: 'Second', biome: 'marsh', lessons: [lesson('c'), lesson('open')] }] });
}"""

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    p = browser.new_context(reduced_motion="reduce", viewport={"width": 390, "height": 844}).new_page()
    p.set_default_timeout(30000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.add_init_script(TUTOR)
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    p.wait_for_function("!!window.Courses")
    p.evaluate(COURSE)
    text = lambda: p.inner_text("#cheat")
    count = lambda: p.evaluate("asked.length")

    # --- Pip writes about what was learned, and only once
    p.evaluate("App.go('course', { id: 'x' })")
    p.click("#cheatSheet")
    p.wait_for_selector("#cheat >> text=Lines about Idea b.")
    assert "Idea c" not in text() and "Second" not in text(), text()
    assert p.locator("#cheat .formula math").count() == 2
    # Code only where the lesson has some, and a mistake of this learner.
    assert p.locator("#cheat article").nth(0).locator("pre,code,.cm-editor").count() == 0
    assert "print(1)" in p.locator("#cheat article").nth(1).inner_text()
    assert "Thinks that b is c" in text()
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth"), "The sheet is wider than the phone"
    p.evaluate("App.go('today'); App.go('cheat', { course: 'x' })")
    p.wait_for_selector("#cheat >> text=Lines about Idea b.")
    assert count() == 1

    # --- the next lesson adds one idea, and only that is asked for
    p.evaluate("fail = true; Courses.update('x', (c) => ({ ...c, done: ['a', 'b', 'c'] })); App.go('cheat', { course: 'x' })")
    p.wait_for_selector("#cheat .notice >> text=Try again")
    assert "use c" in text(), "Without Pip the lesson says what it is about"
    p.evaluate("fail = false")
    p.click("#cheat .notice >> text=Try again")
    p.wait_for_selector("#cheat >> text=Lines about Idea c.")
    assert "Idea a" not in p.evaluate("asked.at(-1).prompt")

    # --- the learner's own words stay, also after a restart
    p.click("[aria-label='Change “Idea a”']")
    p.fill("#cheat textarea", "My **own** words")
    p.keyboard.press("Control+Enter")
    p.wait_for_selector("#cheat >> text=My own words")
    p.click("[aria-label='Change “Idea b”']")
    p.click("text=Leave it out")
    assert "Lines about Idea b" not in text() and "One idea is left out." in text()
    p.reload()
    p.wait_for_function("!!window.Courses")
    p.evaluate("App.go('cheat', { course: 'x' })")
    assert "My own words" in text() and "Lines about Idea b" not in text()
    p.click("text=Show them again")
    p.wait_for_selector("#cheat >> text=Lines about Idea b.")

    # --- on paper there is only the sheet, on white
    p.evaluate("document.documentElement.dataset.theme = 'dusk'")
    p.emulate_media(media="print", reduced_motion="reduce")
    seen = p.evaluate("""() => [...document.querySelectorAll('body > *, main > *, #cheat button')].filter((x) => x.getClientRects().length).map((x) => x.id || x.tagName)""")
    assert seen == ["content", "cheat"], seen
    assert p.evaluate("getComputedStyle(document.body).backgroundColor") == "rgb(255, 255, 255)"
    assert p.pdf(format="A4").startswith(b"%PDF")
    p.emulate_media(media="screen", reduced_motion="reduce")
    p.evaluate("window.print = () => { window.printed = true }")
    p.click("text=Print or save as PDF")
    assert p.evaluate("window.printed")
    # A Mac asks the app instead.
    p.evaluate("""() => { window.print = () => Promise.reject('not allowed'); const old = __TAURI__.core.invoke; __TAURI__.core.invoke = async (cmd, x) => cmd === 'print_page' ? void (window.printed = cmd) : old(cmd, x) }""")
    p.click("text=Print or save as PDF")
    p.wait_for_function("window.printed === 'print_page'")
    assert not errors, errors
    browser.close()
server.shutdown()
print("cheat smoke passed")
