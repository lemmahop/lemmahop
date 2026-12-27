"""Search: finds words in lessons, talks with Pip, notes and material, and opens the very place. Talks outlive the app."""
import english
import json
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
  if(!localStorage.getItem('lemmahop-studio-1'))localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  window.asked=[];
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    if(cmd!=='tutor')return null;
    asked.push(data.request);
    return {answer:'A **flywheel** stores energy, too. Number '+asked.length+'.',usage:{input:1,output:1}}}}};
})()"""
COURSE = """async () => {
  const day = 86400000, now = Date.now(), filler = 'Nothing to see here. '.repeat(90),
    lesson = (id, name, steps) => ({ ...structuredClone(Courses.bundled('chance')).areas[0].lessons[0], id, name, can: 'use it', concept: name, requires: [], cards: [], steps });
  const page = await Material.save({ name: 'Script', text: '# One\\n' + filler + '\\n# Two\\nThe Zener diode holds a voltage. ' + filler });
  Courses.add({ id: 'x', name: 'Circuits', pages: [page, { id: 'gone', name: 'Elsewhere' }], done: ['a', 'b'], evidence: {},
    memory: Object.fromEntries(['a', 'b'].map((id) => [id, { s: 9, d: 5, last: now - day, due: now + 5 * day, reps: 1, lapses: 0, top: 1 }])),
    areas: [{ source: 'p', name: 'First', biome: 'alpine', lessons: [
      lesson('a', 'Storing charge', [
        { type: 'text', text: filler }, { type: 'text', text: filler },
        { type: 'text', text: 'A **capacitor** stores charge, with $Q = C \\\\cdot U$ for every voltage.' },
        { type: 'check', kind: 'number', prompt: 'How many volts does the tank hold?', answer: 7, why: 'The buffer is full at seven.' },
        { type: 'text', text: filler }]),
      lesson('b', 'Capacitor in a filter', [{ type: 'text', text: 'It smooths.' }]),
      lesson('open', 'Supercapacitor', [{ type: 'text', text: 'Not done yet.' }])] }] });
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
    titles = lambda: p.locator("#found .hits strong").all_inner_texts()

    def find(words):
        p.evaluate("App.go('today')")
        p.keyboard.press("/")
        assert p.evaluate("document.activeElement.id") == "search"
        p.fill("#search", words)

    # --- lessons: the name first, then the text. Lessons that were not done stay out.
    find("capacitor")
    p.wait_for_selector("#found .hits")
    assert titles() == ["Capacitor in a filter", "Storing charge"], titles()
    assert not p.is_visible(".ideas"), "The page behind the results is still there"
    # The words of both are marked, and the formula is still one.
    find("CAPACITOR charge")
    p.wait_for_function("document.querySelectorAll('#found .hits strong').length === 1")
    assert [x.lower() for x in p.locator("#found mark").all_inner_texts()] == ["capacitor", "charge"]
    assert p.locator("#found .excerpt math").count() == 1
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth"), "The results are wider than the phone"

    # --- a result opens the very step, and the way back leads to the results
    p.click("#found .hits button")
    p.wait_for_selector(".step.found")
    assert "stores charge" in p.inner_text(".step.found")
    p.wait_for_function("(() => { const r = document.querySelector('.step.found').getBoundingClientRect(); return r.top > 0 && r.bottom < innerHeight })()")
    p.click("#back")
    p.wait_for_selector("#found .hits")
    assert p.input_value("#search") == "CAPACITOR charge"
    # A question opens with its answer.
    find("buffer is full")
    p.wait_for_function("document.querySelector('#found mark')?.textContent === 'buffer'")
    p.click("#found .hits button")
    assert p.is_visible(".step.found details[open]")

    # --- a talk with Pip is kept, also after a restart
    p.evaluate("App.go('lesson', { course: 'x', lesson: 'a', read: true })")
    p.click("#askPip")
    for i in (1, 2):
        p.fill("#askForm textarea", f"What else stores energy, {i}?")
        p.keyboard.press("Enter")
        p.wait_for_selector(f"#talk >> text=Number {i}.")
    p.wait_for_function("Talks.all().then((x) => x[0]?.turns.length === 2)")
    p.reload()
    p.wait_for_function("!!window.Courses")
    find("flywheel")
    p.wait_for_function("document.querySelectorAll('#found .hits strong').length === 2")
    p.click("#found .hits button >> nth=1")
    p.wait_for_selector("#talk .me >> nth=1")
    assert p.is_visible("#dock") and p.locator("#talk .me").count() == 2
    # Pip knows it again, too.
    p.fill("#askForm textarea", "And a third?")
    p.keyboard.press("Enter")
    p.wait_for_selector("#talk >> text=Number 1. >> nth=1")
    assert "What else stores energy, 2?" in p.evaluate("asked[0].prompt")
    # A new conversation ends the old one for good.
    p.click("[aria-label='Start a new conversation']")
    p.wait_for_function("Talks.all().then((x) => !x.length)")
    p.click("#closePip")

    # --- notes and material
    p.evaluate("""() => { const a = document.querySelector('#notes textarea'); a.value = 'First note\\n\\nThe diode was hot'; a.dispatchEvent(new Event('input')) }""")
    find("diode")
    p.wait_for_function("document.querySelectorAll('#found .hits strong').length === 2")
    assert titles() == ["The diode was hot", "Script · Two"], titles()
    assert "1 source is on another device" in p.inner_text("#found")
    p.click("#found .hits button >> nth=1")
    assert "Zener" in p.inner_text("#sourceReader")
    p.click("#sourceReader [aria-label=Close]")
    p.click("#found .hits button >> nth=0")
    assert p.evaluate("(() => { const a = document.querySelector('#notes textarea'); return a.value.slice(a.selectionStart, a.selectionEnd) })()") == "The diode was hot"
    p.click("#closeNotes")

    # --- another form of a word, nothing at all, and an empty field
    find("capacitors")
    p.wait_for_function("document.querySelectorAll('#found .hits strong').length === 2")
    find("xylophone")
    p.wait_for_selector("text=Nothing found for “xylophone”.")
    p.fill("#search", "")
    p.wait_for_selector(".ideas")
    assert not p.inner_text("#found").strip()

    # --- a deleted course takes its talks along
    p.evaluate("Talks.write({ scope: Progress.scope(), course: 'x', lesson: 'a', turns: [{ question: 'q', answer: 'a' }] })")
    p.evaluate("Talks.forget('x')")
    p.wait_for_function("Talks.all().then((x) => !x.length)")
    assert not errors, errors
    browser.close()
server.shutdown()
print("search smoke passed")
