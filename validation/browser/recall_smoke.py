"""A recall asks something new: first what the lesson prepared, then what Pip writes for the next day."""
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
  window.asked=[];window.hold=true;window.questions=[];window.doubts={};
  localStorage.setItem('lemmahop-device','d');
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    if(cmd!=='tutor')return null;
    const r=data.request,say=(x)=>({answer:JSON.stringify(x),data:x,usage:{input:1,output:1}});
    if(r.system.startsWith('You write recall questions')){asked.push(r);while(hold)await new Promise(r=>setTimeout(r,20));return say({questions})}
    if(r.system.startsWith('You test questions'))return say({checks:JSON.parse(r.prompt.slice(r.prompt.indexOf('{'))).steps.map((s)=>({step:s.step,answer:'7',doubt:doubts[s.prompt]||''})),errors:[]});
    throw {code:'failed',message:'Not today'}}}};
})()"""
# Four ideas that are due. Two have new questions left. The third was asked everything,
# and the fourth was missed the last time.
COURSE = """() => {
  const day = 86400000, now = Date.now(), number = (prompt) => ({ type: 'check', kind: 'number', prompt, answer: 7, why: 'Seven.' }),
    explain = (prompt) => ({ type: 'check', kind: 'explain', prompt, answer: 'Because it is seven.', points: ['seven'] }),
    lesson = (id, cards) => ({ ...structuredClone(Courses.bundled('chance')).areas[0].lessons[0], id, name: 'Idea ' + id, can: 'use idea ' + id, concept: 'Idea ' + id, requires: [], cards,
      steps: [{ type: 'text', text: 'Three and four is seven.' }, { type: 'check', kind: 'gap', prompt: id + ' in the lesson is ___', accept: ['seven'], why: 'Seven.' }, explain(id + ' at the end of the lesson?')] }),
    asked = (...q) => q.map(([q, result], i) => ({ time: now - (40 - i) * day, type: 'recall', result, q, g: result ? 3 : 1, ...(result ? {} : { confusion: 'Thinks it is eight' }) })),
    memory = (last) => ({ s: 3, d: 5, last, due: now - 1000, reps: 1, lapses: 0, top: 1 });
  Courses.add({ id: 'x', name: 'X', pages: [], done: ['a', 'b', 'c', 'd'],
    memory: { a: memory(now - 3.0 * day), b: memory(now - 3.1 * day), c: memory(now - 3.2 * day), d: memory(now - 3.3 * day) },
    evidence: { c: asked([0, true], [1, true], [2, true]), d: asked([1, false]) },
    areas: [{ source: 'p', name: 'P', biome: 'alpine', lessons: [lesson('a', [explain('a later?'), number('a new number?')]), lesson('b', [explain('b later?'), number('b new number?')]),
      lesson('c', [number('c old number?')]), lesson('d', [number('d missed number?'), number('d other number?')])] }] });
}"""
QUESTIONS = [
    {"n": 1, "check": {"kind": "number", "prompt": "What does this print?", "code": "```python\nprint(3 + 4)\n```", "lang": "python", "answer": 7, "why": "Three and four."}},
    {"n": 2, "check": {"kind": "number", "prompt": "A doubtful question?", "answer": 7, "why": "Seven."}},
]
PROMPT = "document.querySelector('#lesson .check .prompt').textContent.trim()"
shots = os.environ.get("SHOTS")

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    p = browser.new_context(reduced_motion="reduce", viewport={"width": 1000, "height": 800}).new_page()
    p.set_default_timeout(30000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.add_init_script(TUTOR)
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    p.wait_for_function("!!window.Recall")
    p.evaluate("(q) => { questions = q; doubts = { 'A doubtful question?': 'Two answers fit.' } }", QUESTIONS)
    p.evaluate(COURSE)

    # --- Pip is asked for the two ideas without a new question, with the mistake
    p.wait_for_function("asked.length === 1")
    request = p.evaluate("asked[0].prompt")
    ideas = json.loads(request[request.index("{"):])["ideas"]
    assert [i["lesson"] for i in ideas] == ["Idea c", "Idea d"], ideas
    assert ideas[1]["missed"] == "Thinks it is eight" and "missed" not in ideas[0], ideas
    assert "c old number?" in ideas[0]["asked"] and ideas[0]["last_kind"], ideas

    def answer(value):
        p.fill("#lesson .check input", value)
        p.press("#lesson .check input", "Enter")
        p.wait_for_selector("#lesson .check .feedback")

    def on():
        p.click("#deck button.primary")

    # --- a new question instead of the one that ended the lesson, and in another form
    p.evaluate("App.go('lesson', { recall: ['a', 'b', 'c', 'd'].map((lesson) => ({ course: 'x', lesson })) })")
    p.wait_for_selector("#lesson .check .prompt")
    assert p.evaluate(PROMPT) == "a new number?"
    # Pip finishes while the first questions are being answered.
    p.evaluate("hold = false")
    p.wait_for_function("!!Courses.get('x').fresh?.c")
    assert p.evaluate("Object.keys(Courses.get('x').fresh)") == ["c"], "The doubtful question must not be kept"
    # --- missed: the same round asks for it from another side
    answer("8")
    on()
    # The lesson ended with an explanation, so it is a number here as well.
    assert p.evaluate(PROMPT) == "b new number?"
    answer("7")
    on()
    # --- the new question, with its program
    p.wait_for_function(f"{PROMPT} === 'What does this print?'")
    assert p.inner_text("#lesson .check .codeFigure").strip() == "print(3 + 4)"
    if shots:
        p.screenshot(path=f"{shots}/recall-new.png")
    answer("7")
    assert p.evaluate("Courses.get('x').evidence.c.at(-1).q") == "new"
    on()
    # Nothing new passed for the last one, so it asks what is left.
    assert p.evaluate(PROMPT) == "d other number?"
    answer("7")
    on()
    p.wait_for_selector("#lesson .check input")
    assert "a in the lesson is" in p.evaluate(PROMPT), p.evaluate(PROMPT)
    before = p.evaluate("Courses.get('x').evidence.a.length")
    answer("seven")
    on()
    p.wait_for_selector("#lesson .finish")
    assert p.evaluate("Courses.get('x').evidence.a.length") == before
    # Whoever missed "a" gets a new question for tomorrow, and nobody asks for "d" without end.
    p.wait_for_timeout(1500)
    lessons = [[i["lesson"] for i in json.loads(r[r.index("{"):])["ideas"]] for r in p.evaluate("asked.map((r) => r.prompt)")]
    assert any("Idea a" in x for x in lessons), lessons
    assert sum("Idea d" in x for x in lessons) <= 2 and len(lessons) <= 5, lessons
    assert not errors, errors
    browser.close()
print("Recall passed")
