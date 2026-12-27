"""Practice and mock exams: new questions, a clock, a result at the end, and what it does to the memory."""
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
  window.asked=[];window.hold=false;
  if(!localStorage.getItem('lemmahop-studio-1'))localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  const reply=(r)=>{
    const s=r.system,given=()=>JSON.parse(r.prompt.split('\\n')[1]);
    if(s.startsWith('You write the questions of a mock exam'))
      return {questions:given().ideas.flatMap((x)=>x.lesson==='Idea d'?[]:[{n:x.n,check:
        x.lesson==='Idea a'?{kind:'number',prompt:'New a'+x.asked.length+x.n+': what is 6 plus 7?',answer:13,why:'Count on.'}
        :x.lesson==='Idea b'?{kind:'explain',prompt:'New b'+x.n+': why?',answer:'Because it is so.',points:['one','two']}
        :{kind:'choice',prompt:'New c'+x.n+': which one?',options:[{text:'this'},{text:'that',why:'It is the other one.'}],correct:0,why:'Look closely.'}}])};
    if(s.startsWith('You test questions')) return {checks:[],errors:[]};
    if(s.startsWith('Somebody in a learning app answered')) return {solved:'x',right:true,says:'That one fits as well.',step:{...given().key,correct:1,options:[{text:'this',why:'No.'},{text:'that'}]}};
    if(s.includes('points')) return {points:[true,false],grade:2,feedback:'The second half is missing.',misconception:''};
    throw {code:'failed',message:'Not today'};
  };
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    if(cmd!=='tutor')return null;
    asked.push(data.request);while(hold)await new Promise(r=>setTimeout(r,20));
    const x=reply(data.request);return {answer:JSON.stringify(x),data:x,usage:{input:1,output:1}}}}};
})()"""
COURSE = """() => {
  const day = 86400000, now = Date.now(),
    card = (id) => ({ type: 'check', kind: 'number', prompt: id + ': what is 3 plus 4?', answer: 7, why: 'Count on.' }),
    lesson = (id) => ({ ...structuredClone(Courses.bundled('chance')).areas[0].lessons[0], id, name: 'Idea ' + id, can: 'use ' + id, concept: 'Idea ' + id, requires: [], cards: [card(id)],
      steps: [{ type: 'text', text: 'Seven.' }, { type: 'check', kind: 'explain', prompt: 'Why ' + id + '?', answer: 'So.', points: ['so'] }] }),
    ids = ['a', 'b', 'c', 'd'];
  Courses.add({ id: 'x', name: 'X', pages: [], done: ids, evidence: {},
    memory: Object.fromEntries(ids.map((id, i) => [id, { s: 9, d: 5, last: now - (i + 2) * day, due: now + 5 * day, reps: 1, lapses: 0, top: 1 }])),
    areas: [{ source: 'p', name: 'First', biome: 'alpine', lessons: [lesson('a'), lesson('b')] }, { source: 'q', name: 'Second', biome: 'marsh', lessons: [lesson('c'), lesson('d'), lesson('open')] }] });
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
    sheet = lambda: p.evaluate("JSON.parse(Object.entries(localStorage).find(([k]) => k.startsWith('lemmahop-exam:'))[1])")
    memory = lambda: p.evaluate("Courses.get('x').memory")
    before = memory()

    # --- the way there, and what it is about
    p.evaluate("App.go('course', { id: 'x' })")
    p.click("#practise")
    assert "2 learned" in p.inner_text("#exam fieldset")
    p.click("#exam >> text=Second")
    p.wait_for_selector("text=Practise 2 ideas")
    p.click("#exam >> text=Second")
    p.wait_for_selector("text=Practise 4 ideas")
    p.locator("#exam select").first.select_option("5")

    # --- Pip writes it while somebody is elsewhere. For one idea nothing came, so its card is there.
    p.evaluate("hold = true")
    p.click("text=Write the exam")
    p.wait_for_selector("text=Pip writes 5 questions")
    p.evaluate("App.go('today'); hold = false")
    p.click("#toasts >> text=Open")
    p.wait_for_selector("text=5 questions, 10 minutes")
    items = sheet()["items"]
    assert sorted(q["id"] for q in items) == ["a", "b", "c", "d", "d"] or sorted(q["id"] for q in items) == ["a", "b", "c", "d"], items
    p.evaluate("App.go('today')")
    p.evaluate("App.go('exam', { course: 'x' })")
    p.click("#exam .primary")
    p.wait_for_selector(".clock")
    items = sheet()["items"]
    at = {}
    for i, q in enumerate(items):
        at.setdefault(q["id"], i)
    go = lambda idea: p.click(f".sheet button >> nth={at[idea]}")
    go("a")
    p.fill("#exam .entry input", "13")
    go("b")
    p.fill("#exam textarea", "Because one.")
    go("c")
    p.click("#exam .option:has-text('this')")
    p.click("#exam .option:has-text('that')")
    assert p.locator("#exam .option.picked").count() == 1 and p.locator("#exam .feedback").count() == 0
    assert not memory()["a"]["lapses"] and memory() == before

    # --- a restart. Everything is still there, and the clock went on.
    p.reload()
    p.wait_for_function("!!window.Courses")
    p.evaluate("App.go('course', { id: 'x' })")
    p.click("text=Your mock exam")
    go("a")
    assert p.input_value("#exam .entry input") == "13"
    go("c")
    assert p.inner_text("#exam .option.picked").endswith("that")
    assert p.inner_text(".clock")[:2] in ("9:", "10"), p.inner_text(".clock")
    p.click("#exam >> text=Hand in")
    p.wait_for_selector("dialog[open]")
    p.click("dialog[open] >> text=Go on")
    p.click("#exam >> text=Hand in")
    p.click("dialog[open] .primary")
    p.wait_for_selector("text=Your answers")

    # --- one right, one half, two wrong, of which nobody answered one
    assert p.inner_text("#exam h1") == f"1.5 of {len(items)} right", p.inner_text("#exam h1")
    states = {items[i]["id"]: el.get_attribute("data-state") for i, el in enumerate(p.locator(".answered").all())}
    assert states == {"a": "right", "b": "part", "c": "wrong", "d": "wrong"}, states
    now = memory()
    assert now["a"]["s"] > before["a"]["s"] and now["c"]["lapses"] == 1 and now["d"] == before["d"], now
    assert p.evaluate("Courses.get('x').evidence.b.at(-1).g") == 2 and p.evaluate("Courses.get('x').exams.length") == 1

    # --- that one was right after all
    p.click(".answered >> text=I think I was right")
    p.click("text=Let Pip check")
    p.wait_for_selector("text=You were right")
    now = memory()
    assert now["c"]["lapses"] == 0 and now["c"]["s"] > before["c"]["s"], now["c"]
    assert [e["result"] for e in p.evaluate("Courses.get('x').evidence.c")] == [True]
    assert p.evaluate("Courses.get('x').exams[0].k") == 2.5

    # --- practising what was missed. Knowing it twice on one day changes no date.
    p.evaluate("App.go('exam', { course: 'x' })")
    assert "2.5 of" in p.inner_text(".pastRow")
    p.click("button.pastRow")
    p.click("text=Practise what you missed")
    p.wait_for_selector("#lesson .check")
    p.evaluate("App.go('lesson', { recall: [{ course: 'x', lesson: 'a' }], practice: true, back: 'x' })")
    due = memory()["a"]
    p.fill("#lesson input", "7")
    p.click("#deck .primary")
    p.wait_for_selector("#lesson .won")
    assert memory()["a"] == due and len(p.evaluate("Courses.get('x').evidence.a")) == 2
    p.click("#deck .primary")
    p.click("#deck >> text=Done")
    assert p.evaluate("App.view()") == "course"

    # --- without a tutor, with a clock that runs out while something else is open
    p.evaluate("localStorage.setItem('lemmahop-studio-1', JSON.stringify({ tutor: { provider: 'api' } }))")
    p.reload()
    p.wait_for_function("!!window.Courses")
    p.evaluate("App.go('exam', { course: 'x' })")
    p.click("text=Start the exam")
    p.click("#exam .primary")
    p.wait_for_selector("#exam .entry input")
    p.fill("#exam .entry input", "7")
    p.evaluate("App.go('today')")
    p.evaluate("""() => { const [k, v] = Object.entries(localStorage).find(([k]) => k.startsWith('lemmahop-exam:')); const x = JSON.parse(v); x.time -= 3600000; localStorage.setItem(k, JSON.stringify(x)) }""")
    p.reload()
    p.wait_for_selector("#toasts >> text=The time of your mock exam is over")
    p.wait_for_function("Courses.get('x').exams.length === 2")
    # The clock was set back, so this one counts as the earlier one.
    last = p.evaluate("Courses.get('x').exams.toSorted((a, b) => a.time - b.time)[0]")
    assert last["k"] == 1 and last["spent"] == 10 * 60000, last
    assert not errors, errors
    browser.close()
print("Exams passed")
