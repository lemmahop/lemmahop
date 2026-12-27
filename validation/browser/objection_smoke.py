"""A learner says that they were right. Pip checks it, and whoever is right gets it counted."""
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
TUTOR = """(()=>{
  if(window.origin==='null')return;
  window.asked=[];window.hold=false;window.rulings=[];
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    if(cmd!=='tutor')return null;
    const r=data.request;
    if(r.system.startsWith('Somebody in a learning app answered')){asked.push(r);while(hold)await new Promise(r=>setTimeout(r,20));
      const x=rulings.shift();return {answer:JSON.stringify(x),data:x,usage:{input:1,output:1}}}
    throw {code:'failed',message:'Not today'}}}};
})()"""
COURSE = """() => {
  const day = 86400000, now = Date.now(), text = (text) => ({ type: 'text', text }),
    volt = { type: 'check', kind: 'choice', prompt: 'Where can the resistor go?', options: [{ text: 'before the LED' }, { text: 'behind the LED', why: 'It must limit the current first.' }, { text: 'nowhere', why: 'It is needed.' }], correct: 0, why: 'It limits the current.' },
    sum = { type: 'check', kind: 'number', prompt: 'What is 5 plus 6?', answer: 12, why: 'Count on.' },
    end = { type: 'check', kind: 'explain', prompt: 'Why a resistor?', answer: 'It limits the current.', points: ['limits'] },
    lesson = (id, steps, cards) => ({ ...structuredClone(Courses.bundled('chance')).areas[0].lessons[0], id, name: 'Idea ' + id, can: 'use idea ' + id, concept: 'Idea ' + id, requires: [], cards, steps });
  Courses.add({ id: 'x', name: 'X', pages: [], done: ['r', 's'],
    memory: Object.fromEntries(['r', 's'].map((id, i) => [id, { s: 3, d: 5, last: now - (3 + i / 10) * day, due: now - 1000, reps: 1, lapses: 0, top: 1 }])), evidence: {},
    areas: [{ source: 'p', name: 'P', biome: 'alpine', lessons: [lesson('t', [text('Either side works.'), volt, text('Now a sum.'), sum, end], [structuredClone(volt)]),
      ...['r', 's'].map((id) => lesson(id, [text('Seven.'), end], [{ ...sum, prompt: id + ': what is 3 plus 4?', answer: 8 }, end]))] }] });
}"""
STORED = "Courses.lessons(Courses.get('x')).find((t) => t.id === '{}')"
shots = os.environ.get("SHOTS")

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    p = browser.new_context(reduced_motion="reduce", viewport={"width": 390, "height": 844}).new_page()
    p.set_default_timeout(30000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.add_init_script(TUTOR)
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    p.wait_for_function("!!window.Objection")
    p.evaluate(COURSE)

    def shot(name):
        if shots:
            p.wait_for_timeout(300)
            p.screenshot(path=f"{shots}/objection-{name}.png")

    def rules(*rows):
        p.evaluate("(rows) => { asked.length = 0; rulings.push(...rows) }", list(rows))

    def object_(reason=""):
        p.click("text=I think I was right")
        p.fill(".objection textarea", reason)
        p.click("text=Let Pip check")

    # --- the question is still open. A correction that does not accept the answer goes back once.
    volt = p.evaluate(STORED.format("t") + ".steps[1]")
    both = {**volt, "prompt": "Where does the resistor not help?", "options": [{"text": "before the LED", "why": "It helps there."}, {"text": "behind the LED", "why": "It helps there as well."}, {"text": "nowhere", "why": "It is needed."}]}
    p.evaluate("App.go('lesson', { course: 'x', lesson: 't', fresh: true })")
    p.click("#deck .primary")
    p.click("text=behind the LED")
    p.wait_for_selector("text=I think I was right")
    shot("offer")
    rules({"solved": "Both.", "right": True, "says": "The current is the same on both sides.", "step": {**both, "correct": 0}},
          {"solved": "Both.", "right": True, "says": "The current is the same on both sides.", "step": {**both, "correct": 1}})
    p.click("text=I think I was right")
    shot("reason")
    p.click("text=Cancel")
    object_("The lesson says either side.")
    p.wait_for_selector("text=You were right")
    assert p.locator("#lesson .check button.right").inner_text().endswith("behind the LED") and p.locator("#lesson .check button.wrong").count() == 0
    shot("right")
    sent = p.evaluate("asked.map((r) => r.prompt)")
    assert len(sent) == 2 and "does not accept their answer" in sent[1], sent
    first = json.loads(sent[0].split("\n")[1])
    assert first["they_answered"] == "behind the LED" and first["they_say"] == "The lesson says either side." and first["still_trying"] and first["key"]["correct"] == 0, first
    assert "correct" not in first["question"] and first["lesson"]["steps"] == [{"type": "text", "text": "Either side works."}], first
    now = p.evaluate(STORED.format("t"))
    assert now["steps"][1]["correct"] == now["cards"][0]["correct"] == 1 and now["steps"][1]["prompt"] == both["prompt"], now["steps"][1]
    p.click("#deck .primary")
    p.click("#deck .primary")

    # --- it was given up already, and would come again. Pip says no first, then the learner has a better reason.
    for _ in range(3):
        p.fill("#lesson input", "11")
        p.click("#deck .primary")
    p.wait_for_selector("text=Not this time")
    dots = lambda: p.get_attribute("#line, [aria-label^='Step ']", "aria-label")
    assert dots().endswith("of 6"), dots()
    rules({"solved": "x", "right": False, "says": "You left out one."}, {"solved": "11", "right": True, "says": "Five and six is eleven.", "step": {**p.evaluate(STORED.format("t") + ".steps[3]"), "answer": 11}})
    object_()
    p.wait_for_selector("text=You left out one.")
    assert p.evaluate(STORED.format("t") + ".steps[3].answer") == 12 and dots().endswith("of 6")
    p.evaluate("document.querySelector('.objection').remove()")
    # Coming back, the same question is there once more.
    p.evaluate("App.go('lesson', { course: 'x', lesson: 't' })")
    assert dots().endswith("of 5"), dots()
    for _ in range(3):
        p.fill("#lesson input", "11")
        p.click("#deck .primary")
    assert dots().endswith("of 6"), dots()
    # Pip needs a while, and the learner goes on.
    p.evaluate("hold = true")
    object_("5, 6, 7, 8, 9, 10, 11")
    p.wait_for_selector("text=You can go on meanwhile")
    shot("checks")
    p.click("#deck .primary")
    p.evaluate("hold = false")
    p.wait_for_selector("#toasts >> text=You were right about “Idea t”")
    assert dots().endswith("of 5"), dots()
    assert p.evaluate(STORED.format("t") + ".steps[3].answer") == 11
    p.fill("#lesson textarea:not(.objection textarea)", "It limits the current.")
    p.click("#deck .primary")
    p.click("text=/^Got it/")
    p.wait_for_selector(".finish")
    assert "Worth remembering" not in p.inner_text(".finish")
    done = p.evaluate("Courses.get('x').evidence.t")
    assert [e["result"] for e in done] == [True] and done[0]["k"] == done[0]["n"], done

    # --- a recall was counted as missed. Then it is not, and the idea does not come again at the end.
    p.evaluate("App.go('today')")
    p.click("#today .primary")
    name = p.evaluate("document.querySelector('#lesson .prompt').textContent")[0]
    before = p.evaluate("(id) => Courses.get('x').memory[id]", name)
    p.fill("#lesson input", "7")
    p.click("#deck .primary")
    p.wait_for_selector("text=Not this time")
    assert p.evaluate("(id) => Courses.get('x').memory[id].lapses", name) == 1 and dots().endswith("of 3"), dots()
    rules({"solved": "7", "right": True, "says": "Three and four is seven.", "step": {**p.evaluate(STORED.format(name) + ".cards[0]"), "answer": 7}})
    object_()
    p.wait_for_selector("text=It counts as right now.")
    assert "Next recall tomorrow" not in p.inner_text("#lesson") and "Next recall in" in p.inner_text("#lesson"), p.inner_text("#lesson")
    shot("recall")
    after = p.evaluate("(id) => { const c = Courses.get('x'); return [c.memory[id], c.evidence[id], c.owls.cards[id].due] }", name)
    assert after[0]["lapses"] == 0 and after[0]["s"] > before["s"] and after[0]["reps"] == 2 and after[2] == after[0]["due"], after
    assert [(e["result"], e["g"], e["q"]) for e in after[1]] == [(True, 3, 1)] and dots().endswith("of 2"), [after, dots()]
    assert p.evaluate(STORED.format(name) + ".cards[0].answer") == 7
    # Without a tutor nobody could decide it.
    p.evaluate("localStorage.setItem('lemmahop-studio-1', '{}')")
    assert not errors, errors
    browser.close()
print("Objections passed")
