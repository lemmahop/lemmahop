"""Somebody tells Pip how the course fits them. The lessons that come change, and hard questions show what can be skipped."""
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
  window.asked=[];window.hold=false;window.reply=null;window.says='';
  localStorage.setItem('lemmahop-device','d');
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    if(cmd!=='tutor')return null;
    const r=data.request,s=r.system;asked.push(r);
    const json=(v)=>({answer:JSON.stringify(v),data:v,usage:{input:1,output:1}});
    if(s.startsWith('You look after the plan')){
      while(hold)await new Promise(r=>setTimeout(r,20));
      if(reply.code)throw reply;
      return json(reply)}
    if(s.startsWith('You find out')){const about=JSON.parse(r.prompt.split('\\n')[1]).ask_about;
      return json({questions:about.map(n=>({lesson:n,uses:[],check:{kind:'number',prompt:'Hard question '+n+'?',answer:n,tolerance:0,why:'It is '+n+'.'}}))})}
    if(s.startsWith('You test'))return json({errors:[],checks:JSON.parse(r.prompt.split('\\n')[1]).steps.map(x=>({step:x.step,doubt:'',answer:(x.prompt.match(/(\\d+)\\?/)||[])[1]||''}))});
    if(says)return {answer:says,data:null,usage:{input:1,output:1}};
    throw {code:'failed',message:'Not today'}}}};
})()"""
# Lessons one and two are learned. Three and four are written ahead, the others are a plan.
COURSE = """() => {
  const row = (n, ...needs) => ({ id: 't' + n, name: 'Idea ' + n, can: 'use idea ' + n, needs: needs.map((x) => 'Idea ' + x) }),
    steps = [{ type: 'text', text: 'One and one is two.' }, { type: 'check', kind: 'explain', prompt: 'Why?', answer: 'Counting.', points: ['you count'] }],
    full = (n) => ({ ...structuredClone(Courses.bundled('chance')).areas[0].lessons[0], ...row(n), concept: 'Idea ' + n, requires: [], steps, cards: [] });
  Courses.add({ id: 'x', name: 'X', pages: [], done: ['t1'], target: { goal: 'Python interviews' }, evidence: {},
    areas: [{ source: 'p', name: 'P', biome: 'alpine', lessons: [1, 2, 3, 4].map(full) }],
    plan: { device: 'd', write: 'ahead', about: 'Python', paths: [{ id: 'p', name: 'P', biome: 'alpine', lessons: [row(1), row(2, 1), row(3, 2), row(4, 3)] },
      { id: 'q', name: 'Q', biome: 'autumn', intro: 'More.', lessons: [row(5, 4), row(6, 5), row(7, 6), row(8, 7)] }] } });
}"""
WORDS = "The algorithms are easy for me, but I forgot a lot of Python."
REPLY = """{ seen: 'You know the ideas and miss the syntax. So the tasks get harder, and Python comes back step by step.',
  manner: 'Knows algorithms. Show each piece of Python once before it is needed.', again: true, prove: [5, 7, 1],
  changes: [{ do: 'add', lesson: 3, name: 'Loops in Python', can: 'choose a loop', needs: [], why: 'You said that Python is long ago.' },
    { do: 'drop', lesson: 8, why: 'It only repeats.' }] }"""
PLAN = "Courses.get('x').plan.paths.flatMap((p) => p.lessons.map((t) => t.name.replace('Idea ', '')))"
WRITTEN = "Courses.lessons(Courses.get('x')).map((t) => t.id)"
LOOKS = "asked.filter((r) => r.system.startsWith('You look after'))"

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))

    def page(**options):
        p = browser.new_context(**{"reduced_motion": "reduce", "viewport": {"width": 1100, "height": 900}, **options}).new_page()
        p.set_default_timeout(5000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.add_init_script(TUTOR)
        p.goto(f"http://127.0.0.1:{server.server_port}/")
        p.wait_for_function("!!window.codeEditor")
        p.evaluate(COURSE)
        return p, errors

    def learn(p):
        p.evaluate("App.go('lesson', { course: 'x', lesson: 't2', fresh: true })")
        p.click("#deck .primary")
        p.click("#unsure")
        p.click(".grades button:has-text('Got it')")
        p.wait_for_selector("#lesson .finish")

    p, errors = page()
    learn(p)
    p.click(".finish >> text=Tell Pip how the course fits you")
    assert "you decide what stays" in p.inner_text("#dock")
    # A beginning is only a beginning. What is missing is marked and gets typed over.
    p.click("#dock >> text=I have forgotten a lot of …")
    p.keyboard.type("Python.")
    assert p.input_value("#dock textarea") == "I have forgotten a lot of Python."
    p.fill("#dock textarea", WORDS)
    p.evaluate("reply = " + REPLY + "; hold = true")
    p.keyboard.press("Enter")
    p.wait_for_selector("#dock .replan .thinking")
    assert "thinks about what this changes" in p.inner_text("#dock .replan")
    sent = json.loads(p.evaluate(LOOKS + ".at(-1).prompt").split("\n")[1])
    # What is written but not begun can change as well.
    assert sent["they_say"] == WORDS and [(t["lesson"], t.get("written", False)) for t in sent["planned"]] == [(3, True), (4, True), (5, False), (6, False), (7, False), (8, False)], sent
    assert "THEY TOLD YOU SOMETHING" in p.evaluate(LOOKS + ".at(-1).system")
    p.evaluate("hold = false")
    card = p.locator("#dock .replan")
    card.locator("text=Loops in Python").wait_for()
    text = card.inner_text()
    assert "miss the syntax" in text and "Leave out Idea 8" in text and "Write again: Idea 3 and Idea 4" in text, text
    assert "You may know this already: Idea 5 and Idea 7." in text, text
    assert p.evaluate(PLAN) == list("12345678") and p.evaluate(WRITTEN) == ["t1", "t2", "t3", "t4"], "Nothing changes without a tap"
    # How to teach them is kept at once, and they can read and change it.
    assert p.evaluate("Courses.get('x').target.manner").startswith("Knows algorithms.")

    card.locator("text=Change the plan").click()
    assert p.evaluate(PLAN) == ["1", "2", "Loops in Python", "3", "4", "5", "6", "7"], p.evaluate(PLAN)
    assert p.evaluate(WRITTEN) == ["t1", "t2"], p.evaluate(WRITTEN)
    # It goes back with everything that was written.
    card.locator("text=Undo").click()
    assert p.evaluate(PLAN) == list("12345678") and p.evaluate(WRITTEN) == ["t1", "t2", "t3", "t4"], p.evaluate(WRITTEN)
    # Whoever writes the next lesson is told how.
    p.evaluate("asked.length = 0; void Writer.retry('x', 't5').catch(() => 0)")
    p.wait_for_function("asked.some((r) => r.system.startsWith('You write lessons'))")
    wrote = p.evaluate("asked.find((r) => r.system.startsWith('You write lessons'))")
    assert "Show each piece of Python once" in wrote["prompt"] and "goes before the general rules" in wrote["prompt"], wrote["prompt"][:600]

    # A hard question for each. The one that is solved is skipped, the other one stays.
    assert "Show that you know it" in card.inner_text()
    card.locator("text=Challenge me").click()
    p.wait_for_selector("#lesson >> text=Up to 2 hard questions")
    p.click("#deck .primary")
    p.wait_for_selector("#lesson :text('Hard question 7?')")
    finds = p.evaluate("asked.filter((r) => r.system.startsWith('You find out')).flatMap((r) => JSON.parse(r.prompt.split('\\n')[1]).ask_about)")
    assert sorted(finds) == [5, 7], finds
    p.click("#unsure")
    p.click("#deck .primary")
    p.wait_for_selector("#lesson :text('Hard question 5?')")
    p.fill("#lesson .check:last-of-type input", "5")
    p.keyboard.press("Enter")
    p.click("#deck >> text=See what you skip")
    p.wait_for_selector("#lesson >> text=You go on with")
    end = p.inner_text("#lesson")
    assert "Idea 5" in end and "You skip 1 of" in end, end
    p.click("#deck >> text=Go on")
    assert p.evaluate("Object.keys(Courses.get('x').skipped || {})") == ["t5"], p.evaluate("Courses.get('x').skipped")
    assert not p.evaluate("Courses.get('x').plan.proposal")
    assert not errors, errors

    # In an ordinary talk Pip notices it, and the sign for it is not shown.
    p, errors = page()
    p.evaluate("App.go('lesson', { course: 'x', lesson: 't2', fresh: true })")
    p.evaluate("Pip.open()")
    assert "Tell Pip how the course fits you" in p.inner_text("#dock")
    p.evaluate("says = 'So the ideas are clear and the syntax is not.\\n\\n[[course]]'; reply = " + REPLY)
    p.fill("#dock textarea", WORDS)
    p.keyboard.press("Enter")
    p.wait_for_selector("#dock .replan >> text=Loops in Python")
    assert "[[course]]" in p.evaluate("asked.find((r) => r.system.includes('WHEN THEY TALK ABOUT THE COURSE'))?.system || ''")
    assert "[[" not in p.inner_text("#dock") and "syntax is not." in p.inner_text("#dock")
    assert json.loads(p.evaluate(LOOKS + ".at(-1).prompt").split("\n")[1])["they_say"] == WORDS
    # An ordinary question starts nothing.
    looks = p.evaluate(LOOKS + ".length")
    p.evaluate("says = 'Because you count.'")
    p.fill("#dock textarea", "Why is that so?")
    p.keyboard.press("Enter")
    p.wait_for_selector("#dock >> text=Because you count.")
    assert p.evaluate(LOOKS + ".length") == looks
    # The same suggestion waits beside the map.
    p.keyboard.press("Escape")
    p.evaluate("App.go('course', { id: 'x' })")
    p.click("#planIdeas")
    p.wait_for_selector(".replan:visible >> text=Loops in Python")
    # From the contents too, and Pip can be out of reach without losing the words.
    p.evaluate("Courses.update('x', (c) => ({ ...c, plan: { ...c.plan, proposal: undefined } }))")
    p.click("#courseTabs >> text=Contents")
    p.evaluate("reply = { code: 'offline', message: 'x' }")
    p.click("text=Tell Pip what should change")
    p.fill("#dock textarea", "More practice, please.")
    p.keyboard.press("Enter")
    p.click("#dock .replan >> text=Try again")
    p.wait_for_function(LOOKS + ".at(-1).prompt.includes('More practice, please.')")
    p.evaluate("reply = { seen: 'More practice it is.', manner: 'Wants more practice.', again: false, prove: [], changes: [] }")
    p.click("#dock .replan >> text=Try again")
    p.wait_for_selector("#dock .replan >> text=Pip keeps that in mind")
    # The words can be changed where the goal stands.
    assert p.evaluate("Courses.get('x').target.manner") == "Wants more practice."
    assert not errors, errors

    # On a phone the suggestion fits into the talk.
    p, errors = page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
    learn(p)
    p.evaluate("reply = " + REPLY)
    p.click(".finish >> text=Tell Pip how the course fits you")
    p.fill("#dock textarea", WORDS)
    p.click("#dock form button >> nth=-1")
    p.wait_for_selector("#dock .replan >> text=Challenge me")
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth && document.querySelector('#dock .replan').scrollWidth <= innerWidth")
    assert not errors, errors
    browser.close()
print("ok")
