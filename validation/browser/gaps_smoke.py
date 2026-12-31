"""Pip reads the runs that failed, explains what was missing, and the course goes on from there."""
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
SETUP = """(()=>{
  if(window.origin==='null')return;
  window.asked=[];window.hold=true;window.round=0;window.reply={gaps:[]};
  window.TASK={type:'check',kind:'code',prompt:'Write `total(d)`. It adds the values of a dictionary.',
    starter:'def total(d):\\n    ...',solution:'def total(d):\\n    return sum(d.values())',
    tests:[{call:'total({"a": 1})',want:'1'},{call:'total({"a": 1, "b": 2})',want:'3'}],why:'values() gives the values.',hint:'A loop.'};
  localStorage.setItem('lemmahop-device','d');
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    if(cmd!=='tutor')return null;
    const r=data.request;asked.push(r);
    // Lessons stay in the making. What counts here is what their writer was told.
    if(r.system.startsWith('You write lessons')){
      const mine=window.round;
      while(mine===window.round)await new Promise(r=>setTimeout(r,20));
      throw {code:'cancelled',message:'Stopped'}}
    if(!r.system.startsWith('Somebody worked on a coding task'))throw {code:'failed',message:'Not today'};
    while(hold)await new Promise(r=>setTimeout(r,20));
    if(reply.code)throw reply;
    return {answer:JSON.stringify(reply),data:reply,usage:{input:1,output:1}}}}};
})()"""
COURSE = """() => {
  const row = (n) => ({ id: 't' + n, name: 'Idea ' + n, can: 'use idea ' + n, needs: [] }),
    steps = [{ type: 'text', text: 'A dictionary has keys and values.' }, TASK, { type: 'text', text: 'That was it.' },
      { type: 'check', kind: 'explain', prompt: 'What is a dictionary?', answer: 'Keys with values.', points: ['keys'] }],
    full = (n) => ({ ...structuredClone(Courses.bundled('chance')).areas[0].lessons[0], ...row(n), concept: 'Idea ' + n, requires: [], steps, cards: [] });
  Courses.add({ id: 'x', name: 'X', pages: [], done: ['t1'], target: { goal: 'Write Python again' }, evidence: {},
    areas: [{ source: 'p', name: 'P', biome: 'alpine', lessons: [1, 2].map(full) }],
    plan: { device: 'd', write: 'ahead', about: 'Python', paths: [{ id: 'p', name: 'P', biome: 'alpine', lessons: [1, 2, 3, 4].map(row) }] } });
}"""
GAP = """{ gaps: [{ idea: 'Looping over a dictionary', wrong: 'Expects pairs from `for k, v in d`, but it gives only keys.',
  right: 'A loop over a dictionary gives its **keys**. `d.items()` gives pairs.', known: 0, learned: 0,
  lesson: { name: 'Loops and what they give', can: 'choose between keys, values and items', why: 'In your tries the loop gave keys where you expected pairs.' } }] }"""
PLAN = "Courses.get('x').plan.paths[0].lessons.map((t) => t.name)"

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))

    def page(**options):
        p = browser.new_context(**{"reduced_motion": "reduce", "viewport": {"width": 1100, "height": 900}, **options}).new_page()
        p.set_default_timeout(5000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.add_init_script(SETUP)
        p.goto(f"http://127.0.0.1:{server.server_port}/")
        p.wait_for_function("!!window.codeEditor")
        p.evaluate("CodeTask.looked")
        p.evaluate(COURSE)
        return p, errors

    def attempt(p, code):
        p.click(".codeTask .cm-content")
        p.keyboard.press("ControlOrMeta+a")
        p.keyboard.insert_text(code)
        p.click("#deck .primary")
        # The first run starts Python, also after a reload. A busy machine needs time for that.
        p.wait_for_function(
            "![...document.querySelectorAll('#lesson .feedback.plain')].some((x) => x.innerText.includes(' runs your code.'))", timeout=60000
        )

    def task(p, *tries):
        p.evaluate("App.go('lesson', { course: 'x', lesson: 't2', fresh: true })")
        p.click("#deck .primary")
        p.wait_for_selector(".codeTask .cm-content")
        for code in tries:
            attempt(p, code)

    def finish(p):
        p.click("#deck .primary")
        p.click("#deck .primary")
        p.click("#unsure")
        p.click(".grades button:has-text('Got it')")
        p.wait_for_selector("#lesson .finish")

    READS = "asked.filter((r) => r.system.startsWith('Somebody worked on a coding task'))"
    GOOD = "def total(d):\n    return sum(d.values())"
    WRONG = "def total(d):\n    s = 0\n    for k, v in d:\n        s += v\n    return s"
    ALSO = "def total(d):\n    s = 0\n    for v in d:\n        s += v\n    return s"

    # Right at once: there is nothing to read.
    p, errors = page()
    task(p, GOOD)
    assert "Works" in p.inner_text("#lesson .feedback.right") or p.locator("#lesson .feedback.right").count()
    assert p.evaluate(READS + ".length") == 0 and p.locator(".pipSays").count() == 0

    # Two different tries fail. The same code twice is one try, and closing the app loses none.
    task(p, WRONG, WRONG)
    p.reload()
    p.wait_for_function("!!window.codeEditor")
    p.evaluate("Courses.get('x') || (" + COURSE + ")()")
    p.evaluate("App.go('lesson', { course: 'x', lesson: 't2' })")
    p.wait_for_selector(".codeTask .cm-content")
    attempt(p, ALSO)
    assert p.evaluate(READS + ".length") == 0, "Nothing is sent while the task is open"
    attempt(p, GOOD)
    p.wait_for_selector(".pipSays .thinking")
    sent = json.loads(p.evaluate(READS + "[0].prompt").split("\n")[1])
    assert [t["code"] for t in sent["tries"]] == [WRONG, ALSO] and sent["ended"]["how"] == "it works now", sent
    assert sent["later_lessons"] == ["Idea 3", "Idea 4"] and [t["name"] for t in sent["learned_lessons"]] == ["Idea 1", "Idea 2"], sent
    # Nobody has to wait. The answer comes where the task is.
    assert p.is_enabled("#deck .primary")
    p.evaluate("reply = " + GAP)
    p.evaluate("hold = false")
    p.wait_for_selector(".pipSays >> text=gives its keys")
    assert "gives pairs" in p.inner_text(".pipSays") and "next lessons" in p.inner_text(".pipSays")

    # At the end it can become the next lesson, and that can be taken back.
    finish(p)
    end = p.inner_text(".finish")
    assert "A lesson just for this?" in end and "expected pairs" in end and "Next: Idea 3" in end, end
    p.click(".finish >> text=Make it the next lesson")
    assert p.evaluate(PLAN) == ["Idea 1", "Idea 2", "Loops and what they give", "Idea 3", "Idea 4"], p.evaluate(PLAN)
    assert "Next: Loops and what they give" in p.inner_text(".finish")
    p.click(".finish >> text=Undo")
    assert p.evaluate(PLAN) == ["Idea 1", "Idea 2", "Idea 3", "Idea 4"] and "Next: Idea 3" in p.inner_text(".finish")

    # Who writes the next lesson knows about it, and it stands with what else needs a look.
    def learner(p):
        p.evaluate("asked.length = 0")
        p.evaluate("round++, Writer.drop('x', ['t3']), void Writer.retry('x', 't3')")
        p.wait_for_function("asked.some((r) => r.system.startsWith('You write lessons'))")
        return p.evaluate("asked.find((r) => r.system.startsWith('You write lessons'))")

    writes = learner(p)
    assert "gaps_in_their_code" in writes["prompt"] and "Looping over a dictionary" in writes["prompt"], writes["prompt"][:3000]
    assert "gaps_in_their_code" in writes["system"] + writes["prompt"]
    p.evaluate("App.go('mind')")
    panel = p.locator("section.panel", has_text="What your code showed")
    assert "Looping over a dictionary" in panel.inner_text() and "Add a lesson about it" in panel.inner_text()
    panel.locator("text=Add a lesson about it").click()
    assert p.evaluate(PLAN)[2] == "Loops and what they give"
    # The writer of the new lesson hears what really went wrong.
    p.evaluate("asked.length = 0")
    p.evaluate("((id) => { round++; Writer.drop('x', [id]); void Writer.retry('x', id) })(Courses.get('x').plan.paths[0].lessons[2].id)")
    p.wait_for_function("asked.some((r) => r.system.startsWith('You write lessons'))")
    assert "Expects pairs from" in p.evaluate("asked.find((r) => r.system.startsWith('You write lessons')).prompt")
    assert not errors, errors

    # A slip is a slip. One word takes a wrong finding back.
    p, errors = page()
    task(p, WRONG, GOOD)
    p.evaluate("hold = false")
    p.wait_for_selector(".pipSays >> text=Only slips")
    p.evaluate("reply = " + GAP)
    task(p, WRONG, GOOD)
    p.click(".pipSays >> text=It was only a slip")
    assert "Then Pip forgets it" in p.inner_text(".pipSays")
    finish(p)
    assert "just for this" not in p.inner_text(".finish")
    assert p.evaluate("Gaps.open(Courses.get('x')).length") == 0
    # Pip cannot be reached: the lesson goes on as if nothing were.
    p.evaluate("reply = { code: 'offline', message: 'x' }")
    task(p, WRONG, GOOD)
    p.wait_for_function("!document.querySelector('.pipSays')")
    finish(p)
    assert not errors, errors

    # Whoever goes on before Pip has finished reads it at the end. On a phone it fits.
    p, errors = page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
    p.evaluate("Ways.tap(false)")
    task(p, WRONG, GOOD)
    finish(p)
    assert "just for this" not in p.inner_text(".finish")
    p.evaluate("reply = " + GAP)
    p.evaluate("hold = false")
    p.wait_for_selector(".finish >> text=A lesson just for this?")
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
    p.click(".finish >> text=No, thanks")
    assert "just for this" not in p.inner_text(".finish")
    assert not errors, errors
    browser.close()
print("ok")
