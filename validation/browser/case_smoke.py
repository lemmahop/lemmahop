"""A case at the end of a path: written, tested by somebody else, played with few looks, solved or not."""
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
# Clue 1 rules out B and C, clue 2 rules out D, clue 3 rules out B, 4 and 5 nothing.
CASE = {
    "title": "The pump that never rests", "story": "Jana starts the pump. It should stop after three seconds. It does not.",
    "question": "Why does it not stop?", "ending": "Jana puts in a new switch and a diode.",
    "clues": [{"look": "Measure at the gate", "shows": "It shows $0$ V."}, {"look": "Pull the cable", "shows": "The pump stops."}, {"look": "Follow the wire", "shows": "It is plugged in."}, {"look": "Ask the neighbour", "shows": "She heard nothing."}, {"look": "Look at the clock", "shows": "It is noon."}],
    "answers": [{"text": "A: the switch is broken", "against": [], "why": "Everything fits.", "lesson": 1}, {"text": "B: the wire is loose", "against": [1, 3], "why": "The wire is plugged in.", "lesson": 2}, {"text": "C: the program hangs", "against": [1], "why": "Then the gate would be high.", "lesson": 1}, {"text": "D: it is wired past the switch", "against": [2], "why": "Then the cable would not matter.", "lesson": 2}],
}
TUTOR = """(()=>{
  if(window.origin==='null')return;
  window.asked=[];window.hold=false;window.bad=0;window.fail=false;
  const CASE=%s;
  if(!localStorage.getItem('lemmahop-studio-1'))localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  const reply=(r)=>{
    if(fail)throw {code:'limit',message:'x'};
    if(r.system.startsWith('You set up a case'))return CASE;
    if(r.system.startsWith('You test a case')){const read=CASE.answers.map((a,i)=>({n:i+1,against:[...a.against]}));if(bad){bad--;read[0].against=[4]}return {answers:read}}
    throw {code:'failed',message:'Not today'};
  };
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    if(cmd!=='tutor')return null;
    asked.push(data.request);while(hold)await new Promise(r=>setTimeout(r,20));
    const x=reply(data.request);return {answer:JSON.stringify(x),data:x,usage:{input:1,output:1}}}}};
})()""" % json.dumps(CASE)
COURSE = """() => {
  const day = 86400000, now = Date.now(),
    lesson = (id) => ({ ...structuredClone(Courses.bundled('chance')).areas[0].lessons[0], id, name: 'Idea ' + id, can: 'use ' + id, concept: 'Idea ' + id, requires: [], cards: [],
      steps: [{ type: 'text', text: 'Seven.' }, { type: 'check', kind: 'explain', prompt: 'Why ' + id + '?', answer: 'So.', points: ['so'] }] }),
    ids = ['a', 'b'];
  Courses.add({ id: 'x', name: 'X', pages: [], done: ids, evidence: { a: [{ time: now, type: 'quiz', result: true }] },
    memory: Object.fromEntries(ids.map((id) => [id, { s: 9, d: 5, last: now, due: now + 5 * day, reps: 1, lapses: 0, top: 1 }])),
    areas: [{ source: 'p', name: 'First', biome: 'alpine', lessons: [lesson('a'), lesson('b')] }, { source: 'q', name: 'Second', biome: 'marsh', lessons: [lesson('c'), lesson('d')] }] });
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
    case = lambda: p.evaluate("Courses.get('x').cases.p")
    clue = lambda text: p.click(f".clue >> text={text}")
    suspect = lambda letter: p.locator(".suspect", has_text=letter + ":")

    # --- a finished day and a finished path offer it, the other path does not
    p.evaluate("App.go('today')")
    p.wait_for_selector("text=Solve a case: First")
    assert p.evaluate("[Case.whole(Courses.get('x'), Courses.areas(Courses.get('x'))[0]), Case.whole(Courses.get('x'), Courses.areas(Courses.get('x'))[1])]") == [True, False]
    p.click("text=Solve a case: First")

    # --- the second reader objects once, so it is repaired. Meanwhile somebody is elsewhere.
    p.evaluate("hold = true; bad = 1")
    p.click("text=Set up the case")
    p.wait_for_selector("text=Pip thinks up a case")
    p.evaluate("App.go('today'); hold = false")
    p.click("#toasts >> text=Open")
    p.wait_for_selector("#case h1 >> text=The pump that never rests")
    asked = p.evaluate("asked.map((r) => r.prompt)")
    assert len(asked) == 4 and "clue 4 speaks against the right answer (1)" in asked[2], len(asked)
    assert "against" not in asked[1].split("\n", 1)[1] and "Everything fits" not in asked[1]

    # --- three looks, one of them for nothing. An accusation too early shows what speaks against it.
    assert p.is_visible("text=3 looks left")
    assert not p.locator("#case", has_text="She heard nothing").count()
    clue("Ask the neighbour")
    p.wait_for_selector("text=2 looks left")
    assert p.is_visible("text=She heard nothing.")
    suspect("C").locator("text=This is it").click()
    p.wait_for_selector("text=It was possible, but this speaks against it")
    assert p.is_visible("text=2 looks left") and "Then the gate would be high." in suspect("C").inner_text()
    assert suspect("C").locator("text=Read “Idea a” again").count() == 1
    # What was seen already is said, and costs nothing more.
    suspect("B").locator("text=This is it").click()
    p.wait_for_selector("text=A clue you have seen speaks against it")
    # The lesson and back again, nothing is lost.
    suspect("B").locator("text=Read “Idea b” again").click()
    p.wait_for_selector("#lesson >> text=Seven.")
    p.evaluate("App.go('case', { course: 'x', path: 'p' })")
    suspect("D").locator("text=Rule it out").click()
    assert "out" in suspect("D").get_attribute("class") and not suspect("D").locator("text=This is it").count()
    suspect("D").locator("text=Possible after all").click()
    clue("Look at the clock")
    clue("Pull the cable")
    p.wait_for_selector("text=No look left. Now decide.")
    assert p.is_disabled("button.clue")
    suspect("A").locator("text=This is it").click()
    p.wait_for_selector("text=Case solved")
    text = p.inner_text(".solution")
    assert "Solved at the third try." in text and "Measure at the gate" in text and "a new switch and a diode" in text, text
    # Now every clue may be opened, and the memory of the ideas is as before.
    clue("Follow the wire")
    p.wait_for_selector("text=It is plugged in.")
    assert case()["solved"] and case()["count"] == 1 and p.evaluate("Courses.get('x').memory.a.reps") == 1
    p.evaluate("App.go('today')")
    assert not p.locator("#today", has_text="Solve a case").count()

    # --- another one, proven on the shortest way. Both orders are shuffled.
    p.evaluate("App.go('case', { course: 'x', path: 'p' })")
    p.click("text=Another case")
    p.wait_for_selector("text=3 looks left")
    assert "The pump that never rests" in p.evaluate("asked.at(-2).prompt").split("cases_before")[1]
    clue("Measure at the gate")
    clue("Pull the cable")
    suspect("A").locator("text=This is it").click()
    p.wait_for_selector("text=Proven with 2 clues. Fewer are not enough.")
    assert case()["count"] == 2 and case()["proven"]

    # --- a lucky guess is called one, and giving up shows everything
    p.click("text=Another case")
    p.wait_for_selector("text=3 looks left")
    suspect("A").locator("text=This is it").click()
    p.wait_for_selector("text=3 other explanations still fit what you saw")
    p.click("text=Another case")
    p.wait_for_selector("text=3 looks left")
    p.click("text=Show me the solution")
    p.click("dialog >> text=Show it")
    p.wait_for_selector(".solution >> text=The solution")
    assert case()["gaveUp"] and case()["count"] == 3
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")

    # --- no luck with the tutor: the old case stays, and it can be tried again
    p.evaluate("fail = true")
    p.click("text=Another case")
    p.wait_for_selector("#case .notice >> text=Try again")
    assert case()["gaveUp"]
    p.evaluate("fail = false; bad = 9")
    p.click("#case .notice >> text=Try again")
    p.wait_for_selector("text=This case did not work out")
    p.evaluate("bad = 0")
    p.click("#case .notice >> text=Try again")
    p.wait_for_selector("text=3 looks left")
    assert not errors, errors
    browser.close()
server.shutdown()
print("case smoke passed")
