"""Practice tools are ordered by a lesson, built, tested, repaired, reused, changed and removed."""
import core
import english
import json
import os
import re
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
examples = Path("app/kit/examples.ts").read_text()
BEAM, WEB = (re.search(rf"export const {x} = String\.raw`(.*?)`;", examples, re.S)[1] for x in ("BEAM", "WEB"))
# The tutor. A lesson about levers wants a beam, the first beam has a mistake, and so on.
SETUP = """(()=>{
  if(window.origin==='null')return;
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  localStorage.setItem('lemmahop-device','d');
  window.BEAM=""" + json.dumps(BEAM) + """;window.WEB=""" + json.dumps(WEB) + """;
  window.blind=false;window.stall=false;window.broken='';window.nonsense=0;window.asked=[];window.hold=false;window.repairs=[];window.looks=[];window.made=[];
  const json=(v)=>({answer:JSON.stringify(v),data:v,usage:{input:1,output:1}}), text=(s)=>({answer:s,data:null,usage:{input:1,output:1}});
  window.lesson=(tool)=>({concept:'Mean',steps:[{type:'text',text:'A small weight far out holds a big one.'},{type:'check',kind:'number',prompt:'What is 2 times 3?',answer:6,why:'Three and three.'},
    {type:'check',kind:'tool',tool,prompt:'Bring the beam into balance.',setup:{weights:[{kg:3,at:-2,fixed:true},{kg:2}]},goal:{all:true},solved:{at:[-2,3]},why:'Both sides pull with 6.',hint:'Count the steps.'},
    {type:'text',text:'Weight times distance has to be equal.'},{type:'check',kind:'explain',prompt:'When is a beam level?',answer:'When weight times distance is equal.',points:['weight times distance']}],cards:[]});
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    if(cmd!=='tutor')return null;
    const r=data.request,s=r.system;asked.push(r);""" + core.PICTURES + """
    if(blind&&r.image)throw {code:'input',message:'Choose a smaller picture.'};
    if(broken&&s.startsWith(broken))throw {code:'failed',message:'Not today'};
    if(nonsense&&s.startsWith('You write lessons')&&nonsense--)return json({steps:[]});
    while(hold)await new Promise(r=>setTimeout(r,20));
    if(s.startsWith('You write lessons')){
      const tool=JSON.parse(r.prompt.split('\\n').find(l=>l.startsWith('{'))).practice_tools?.[0];
      return json(tool?lesson(tool.id):{build:{name:'Beam balance',about:'Put weights on a beam.',must:'Weights that can be put on a beam.'}})}
    if(s.startsWith('You program')){
      // It arrives line by line, and the page can see that it does.
      while(stall){data.onEvent.onmessage?.({text:'a\\nb\\n'});await new Promise(r=>setTimeout(r,100))}
      return text(made.shift())}
    if(s.startsWith('You repair and extend'))return text(repairs.shift());
    if(s.startsWith('You test an interactive'))return json({problems:looks.shift()||[]});
    if(s.startsWith('You test'))return json({errors:[],checks:[{step:2,answer:'6',doubt:''},{step:3,answer:'skip',doubt:''}]});
    throw {code:'failed',message:'Not today'}}}};
})()"""
COURSE = """() => {
  const row = (n) => ({ id: 't' + n, name: 'Idea ' + n, can: 'use idea ' + n, needs: [] }),
    first = { ...structuredClone(Courses.bundled('chance')).areas[0].lessons[0], ...row(1), concept: 'Idea 1', requires: [], cards: [],
      steps: [{ type: 'text', text: 'One.' }, { type: 'check', kind: 'explain', prompt: 'Why?', answer: 'Counting.', points: ['you count'] }] };
  Courses.add({ id: 'x', name: 'Levers', pages: [], done: ['t1'], evidence: {}, areas: [{ source: 'p', name: 'P', biome: 'alpine', lessons: [first] }],
    plan: { device: 'd', write: 'paused', about: 'Levers', paths: [{ id: 'p', name: 'P', biome: 'alpine', lessons: [row(1), row(2), row(3), row(4)] }] } });
}"""
ASKED = "asked.map((r) => r.system.split(' ').slice(0, 5).join(' '))"
shots = os.environ.get("SHOTS")

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    p = browser.new_context(reduced_motion="reduce", viewport={"width": 1100, "height": 1000}).new_page()
    p.set_default_timeout(30000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.add_init_script(SETUP)
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    p.wait_for_function("!!window.Toolsmith")
    p.evaluate(COURSE)

    def shot(name):
        if shots:
            p.wait_for_timeout(500)
            p.screenshot(path=f"{shots}/workshop-{name}.png")

    # --- a lesson orders what it needs. The first draft turns the wrong way, a second look finds one more thing.
    edit = lambda before, after: f"~~~edit\n<<<<<<< before\n{before}\n=======\n{after}\n>>>>>>> after\n~~~"
    sign = "const turn = (setup, at) => pull(setup, at, 1) - pull(setup, at, -1);"
    broken = "const turn = (setup, at) => pull(setup, at, 1) + pull(setup, at, -1);"
    assert sign in BEAM
    p.evaluate("([a, b, c]) => { made.push(a); repairs.push(b, c); looks.push([{ text: 'The word is wrong.', serious: true }]); hold = true }",
               [BEAM.replace(sign, broken), edit(broken, sign), edit('"The beam is level."', '"The beam is in balance."')])
    p.evaluate("App.go('course', { id: 'x' })")
    p.click("#courseTabs >> text=Contents")
    p.evaluate("void Writer.retry('x', 't2')")
    p.wait_for_function("asked.length === 1")
    # Building takes minutes. A clock and the lines so far show that it goes on.
    p.evaluate("stall = true; hold = false")
    line = "Number(document.querySelector('#stopCard .chip')?.innerText.match(/Building “Beam balance” · line (\\d+)\\s·\\s\\d+:\\d\\d/)?.[1])"
    p.evaluate("App.go('course', { id: 'x', lesson: 't2' })")
    p.locator("#sidePanel .lessonRow:has-text('Idea 2')").click()
    first = p.wait_for_function(line).json_value()
    clock = p.inner_text("#stopCard .since")
    p.wait_for_function(f"{line} > {first}")
    assert p.inner_text("#stopCard .since") != clock, "The clock stands still"
    p.evaluate("App.go('today')")
    p.wait_for_function("/Building “Beam balance” · line \\d+ · \\d+:\\d\\d/.test(document.querySelector('#today .working')?.innerText)")
    shot("progress")
    p.evaluate("App.go('course', { id: 'x' })")
    p.evaluate("stall = false")
    p.wait_for_function("Courses.lessons(Courses.get('x')).length === 2")
    said = p.evaluate(ASKED)
    assert said[1:] == ["You write lessons for a", "You program interactive elements for", *["You repair and extend an", "You test an interactive element"] * 2,
                        "You write lessons for a", "You test a lesson before"], said
    mend = p.evaluate("asked.filter((r) => r.system.startsWith('You repair and extend')).map((r) => r.prompt)")
    assert "Sample 1" in mend[0] and "does not" in mend[0] and "The word is wrong." in mend[1] and broken not in mend[1], mend[0][-900:]
    tool = p.evaluate("Courses.get('x').tools[0]")
    assert tool["name"] == "Beam balance" and "in balance" in tool["code"] and tool["id"].startswith("beam-balance-"), tool["id"]
    step = p.evaluate("Courses.lessons(Courses.get('x'))[1].steps[2]")
    assert step["tool"] == tool["id"] and "6 on the right" in step["shows"], step

    # The next lesson finds it on the shelf.
    p.evaluate("asked.length = 0; void Writer.retry('x', 't3')")
    p.wait_for_function("Courses.lessons(Courses.get('x')).length === 3")
    assert not [s for s in p.evaluate(ASKED) if s.startswith(("You program", "You repair"))]
    offered = p.evaluate("asked.find((r) => r.system.startsWith('You write lessons')).prompt")
    assert tool["id"] in offered and '"guide"' in offered, offered[:400]

    # --- beside the map
    p.wait_for_function("document.querySelector('.outline')?.innerText.includes('1 lesson is still a plan')")
    p.click(".toolList >> text=Beam balance")
    p.wait_for_function("document.querySelector('.toolDialog .tool') && !document.querySelector('.tool.starting')")
    text = p.inner_text(".toolDialog")
    assert "Put weights on a beam." in text and "Idea 2, Idea 3" in text, text
    shot("open")
    p.click(".toolDialog >> text=Another example")
    p.locator(".toolDialog iframe").content_frame.get_by_role("button", name="4 kg, not on the beam").wait_for()
    # A change must not break the lessons there are.
    p.evaluate("(list) => { asked.length = 0; repairs.push(...list) }", [edit("if (goal.all) {", "{ rows.push({ ok: state.colour === 'red', text: 'It is not red.' });"), edit("ok: state.colour === 'red'", "ok: !goal.colour || state.colour === goal.colour")])
    p.fill(".toolWish textarea", "Let me paint the weights.")
    p.click("text=Let Pip change it")
    p.wait_for_selector("text=“Beam balance” is ready.")
    mend = p.evaluate("asked.filter((r) => r.system.startsWith('You repair and extend')).map((r) => r.prompt)")
    assert "Let me paint the weights." in mend[0] and len(mend) == 2 and "It is not red." in mend[1], mend[1][-700:]
    now = p.evaluate("Courses.get('x').tools")
    assert len(now) == 1 and now[0]["id"] == tool["id"] and now[0]["time"] > tool["time"] and "goal.colour" in now[0]["code"]

    # --- asked for by hand, it finds its own name
    p.evaluate("(text) => made.push('~~~name\\nWho eats whom\\nConnect living things with arrows.\\n~~~\\n' + text)", WEB)
    p.click("text=Ask Pip for a tool")
    p.fill(".toolWish textarea", "Something with animals")
    p.evaluate("hold = true")
    p.click("text=Let Pip build it")
    p.wait_for_selector(".toolSite")
    assert "Building “New practice tool”" in p.inner_text(".toolSite") and p.locator("text=Ask Pip for a tool").count() == 0
    shot("building")
    p.evaluate("hold = false")
    p.locator("#toasts > div", has_text="Who eats whom").locator("text=Try it").click()
    p.wait_for_selector(".toolDialog h2:text('Who eats whom')")
    assert "Connect living things" in p.inner_text(".toolDialog") and "the_learner_asks_for" in p.evaluate("asked.findLast((r) => r.system.startsWith('You program')).prompt")
    p.click(".toolDialog [aria-label=Close]")
    # What never works is not kept, and the learner hears about it.
    p.evaluate("made.push('Sorry, I cannot do that.', 'No.', 'No.', 'No.', 'No.')")
    p.click("text=Ask Pip for a tool")
    p.fill(".toolWish textarea", "A time machine")
    p.click("text=Let Pip build it")
    p.wait_for_selector(".toolList >> text=did not pass its tests")
    assert p.evaluate("Courses.get('x').tools.length") == 2

    # --- a course without them, and a lesson whose tool is gone
    p.click("text=Pip may build tools for new lessons")
    assert p.evaluate("Toolsmith.may(Courses.get('x'), 't4')") is False
    p.click("text=Pip may build tools for new lessons")
    assert p.evaluate("Toolsmith.may(Courses.get('x'), 't4')") is True
    p.click(".toolList >> text=Beam balance")
    p.click("text=Remove this tool")
    p.click("dialog >> text=/^Remove$/")
    p.wait_for_function("Courses.get('x').tools.length === 1")
    p.evaluate("App.go('lesson', { course: 'x', lesson: 't2', fresh: true })")
    p.click("#deck .primary")
    p.fill("#lesson input", "6")
    p.click("#deck .primary")
    p.click("#deck .primary")
    p.wait_for_selector("text=This exercise needs a practice tool")
    text = p.inner_text("#lesson")
    assert "6 on the left and 6 on the right" in text and "Both sides pull with 6." in text, text
    p.click("#deck .primary")

    # --- a lesson that fails at the end goes on there, also after the app was closed. A new attempt pays only for what is missing.
    p.evaluate("""(beam) => { Courses.update('x', (c) => ({ ...c, tools: [], plan: { ...c.plan, paths: [{ ...c.plan.paths[0], lessons: [...c.plan.paths[0].lessons, { id: 't5', name: 'Idea 5', can: 'use idea 5', needs: [] }] }] } }));
      broken = 'You test an'; asked.length = 0; made.push(beam) }""", BEAM)
    assert p.evaluate("Writer.retry('x', 't5').catch((e) => [e.code, e.kept])") == ["failed", True]
    assert p.evaluate(ASKED) == ["Somebody is about to write", "You write lessons for a", "You program interactive elements for", *["You test an interactive element"] * 2], p.evaluate(ASKED)
    # Meanwhile they learn something, which changes nothing about it.
    p.evaluate("Courses.update('x', (c) => ({ ...c, evidence: { t1: [{ type: 'recall', result: false, confusion: 'Mixed up the sides.', time: Date.now() }] } }))")
    p.evaluate("App.go('course', { id: 'x' })")
    p.reload()
    p.wait_for_function("!!window.Toolsmith && !!Courses.get('x')")
    p.evaluate("(beam) => { made.push('This is asked for only once.'); void Writer.retry('x', 't5') }", BEAM)
    p.wait_for_function("Courses.lessons(Courses.get('x')).length === 4")
    assert p.evaluate(ASKED) == ["You test an interactive element", "You write lessons for a", "You test a lesson before"], p.evaluate(ASKED)
    # A reply that cannot be used is not given again.
    p.evaluate("Courses.update('x', (c) => ({ ...c, plan: { ...c.plan, paths: [{ ...c.plan.paths[0], lessons: [...c.plan.paths[0].lessons, { id: 't6', name: 'Idea 6', can: 'use idea 6', needs: [] }] }] } })); nonsense = 4; asked.length = 0")
    said = [p.evaluate("Writer.retry('x', 't6').then(() => 'there', (e) => e.code)") for _ in range(3)]
    assert said == ["format", "format", "there"], said

    # --- a tutor that takes no pictures. Nobody looks at the tool then, but the lesson arrives.
    p.evaluate("(beam) => { Courses.update('x', (c) => ({ ...c, tools: [] })); blind = true; asked.length = 0; made.push(beam); void Writer.retry('x', 't4') }", BEAM)
    p.wait_for_function("Courses.lessons(Courses.get('x')).some((t) => t.id === 't4')")
    tests = p.evaluate("asked.filter((r) => r.system.startsWith('You test an interactive')).map((r) => !!r.image)")
    assert tests == [True, False] and p.evaluate("Courses.lessons(Courses.get('x')).find((t) => t.id === 't4').steps[2].tool === Courses.get('x').tools[0].id"), tests
    assert not errors, errors
    browser.close()
print("Workshop passed")
