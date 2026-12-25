"""After a path Pip looks at the results and suggests changes to the plan. A tap accepts them, and they can go back."""
import english
import json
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
TUTOR = """(()=>{
  if(window.origin==='null')return;
  window.asked=[];window.hold=true;window.reply=null;
  localStorage.setItem('lemmahop-device','d');
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    if(cmd!=='tutor')return null;
    const r=data.request;asked.push(r);
    if(!r.system.startsWith('You look after the plan'))throw {code:'failed',message:'Not today'};
    while(hold)await new Promise(r=>setTimeout(r,20));
    if(reply.code)throw reply;
    return {answer:JSON.stringify(reply),data:reply,usage:{input:1,output:1}}}}};
})()"""
# Path one is learned but for its last lesson. Path two is a plan.
COURSE = """() => {
  const row = (n, ...needs) => ({ id: 't' + n, name: 'Idea ' + n, can: 'use idea ' + n, needs: needs.map((x) => 'Idea ' + x) }),
    steps = [{ type: 'text', text: 'One and one is two.' }, { type: 'check', kind: 'number', prompt: 'One and one?', answer: 2, why: 'Two.' },
      { type: 'check', kind: 'explain', prompt: 'Why?', answer: 'Counting.', points: ['you count'] }],
    full = (n) => ({ ...structuredClone(Courses.bundled('chance')).areas[0].lessons[0], ...row(n), concept: 'Idea ' + n, requires: [], steps, cards: [] }),
    quiz = (time, more) => ({ time, type: 'quiz', result: true, n: 4, k: 3, ...more });
  Courses.add({ id: 'x', name: 'X', pages: [], done: ['t1', 't2'], target: { goal: 'Count well' },
    evidence: { t1: [quiz(1, { p: 1 })], t2: [{ time: 2, type: 'quiz', result: false, confusion: 'Thinks one is two' }, quiz(3)] },
    areas: [{ source: 'p', name: 'P', biome: 'alpine', lessons: [1, 2, 3].map(full) }],
    plan: { device: 'd', write: 'ahead', about: 'Counting', paths: [{ id: 'p', name: 'P', biome: 'alpine', lessons: [row(1), row(2, 1), row(3, 2)] },
      { id: 'q', name: 'Q', biome: 'autumn', intro: 'More.', lessons: [row(4, 3), row(5, 4), row(6, 5), row(7, 6)] }] } });
}"""
IDEAS = """{ seen: 'You count well. Idea 2 came back once.', changes: [
  { do: 'add', lesson: 5, name: 'Two in pictures', can: 'draw two', needs: ['Idea 2'], why: 'You mixed up one and two.' },
  { do: 'drop', lesson: 7, why: 'You can do this already.' }, { do: 'drop', lesson: 1, why: 'Learned lessons stay.' }] }"""
PLAN = "Courses.get('x').plan.paths[1].lessons.map((t) => t.name)"

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))

    def page(**options):
        p = browser.new_context(**{"reduced_motion": "reduce", "viewport": {"width": 1100, "height": 900}, **options}).new_page()
        p.set_default_timeout(30000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.add_init_script(TUTOR)
        p.goto(f"http://127.0.0.1:{server.server_port}/")
        p.wait_for_function("!!window.codeEditor")
        p.evaluate(COURSE)
        return p, errors

    def learn(p):
        p.evaluate("App.go('lesson', { course: 'x', lesson: 't3', fresh: true })")
        p.click("#deck .primary")
        p.fill("#lesson input", "2")
        p.click("#deck .primary")
        p.click("#deck .primary")
        p.click("#unsure")
        p.click(".grades button:has-text('Got it')")
        p.wait_for_selector("#lesson .finish")

    p, errors = page()
    looks = "asked.filter((r) => r.system.startsWith('You look after')).length"
    assert p.evaluate(looks) == 0
    learn(p)
    # Nobody has to wait for it.
    assert "checks whether the rest" in p.inner_text(".finish .replan:visible")
    assert p.inner_text("#deck .primary").startswith(("Next lesson", "Back to the map"))
    data = json.loads(p.evaluate("asked.find((r) => r.system.startsWith('You look after')).prompt").split("\n")[1])
    assert data["goal"] == "Count well" and [t["name"] for t in data["learned"]] == ["Idea 1", "Idea 2", "Idea 3"], data
    assert data["learned"][0]["pace"] == "too easy" and data["learned"][1]["missed_ideas"] == ["Thinks one is two"]
    assert [t["lesson"] for t in data["planned"]] == [4, 5, 6, 7] and "Python" in data["can_run"]
    p.evaluate("reply = " + IDEAS)
    p.evaluate("hold = false")
    p.wait_for_selector(".finish .replan:visible h3")
    text = p.inner_text(".finish .replan:visible")
    assert "New: Two in pictures" in text and "Leave out Idea 7" in text and "mixed up one and two" in text and "Learned lessons" not in text, text
    assert p.evaluate(PLAN) == ["Idea 4", "Idea 5", "Idea 6", "Idea 7"], "Nothing changes without a tap"

    # It waits beside the map, also after a restart. One of the two is enough.
    p.reload()
    p.wait_for_function("!!window.codeEditor")
    p.evaluate("Courses.get('x') || (" + COURSE + ")()")
    p.evaluate("App.go('course', { id: 'x' })")
    p.click("#planIdeas")
    p.locator(".replan label").nth(1).click()
    # The page draws itself again while Pip writes. The choice and the keyboard stay.
    p.evaluate("document.querySelector('.replan').old = true; window.dispatchEvent(new Event('writing'))")
    p.wait_for_function("!document.querySelector('.replan').old")
    ticks = "[...document.querySelectorAll('.replan input')].map((x) => x.checked)"
    assert p.evaluate(ticks) == [True, False], p.evaluate(ticks)
    assert p.evaluate("document.activeElement === document.querySelectorAll('.replan input')[1]")
    p.click(".replan >> text=Change the plan")
    assert p.evaluate(PLAN) == ["Idea 4", "Two in pictures", "Idea 5", "Idea 6", "Idea 7"], p.evaluate(PLAN)
    assert not p.evaluate("Courses.get('x').plan.proposal") and "The plan is changed" in p.inner_text(".replan")
    # The map beside it follows at once, and the keyboard stays where it was.
    on_map = "[...document.querySelectorAll('#map .stop')].map((b) => b.innerText.trim())"
    assert "Two in pictures" in p.evaluate(on_map), p.evaluate(on_map)
    assert p.evaluate("document.activeElement.textContent") == "Undo"
    p.click(".replan >> text=Undo")
    assert p.evaluate(PLAN) == ["Idea 4", "Idea 5", "Idea 6", "Idea 7"]
    assert "Two in pictures" not in p.evaluate(on_map), p.evaluate(on_map)
    # The same path is not looked at twice. Somebody can ask at any time.
    assert p.evaluate("Replan.due(Courses.get('x'))") == ""
    p.click("#courseTabs >> text=Contents")
    p.evaluate("reply = { seen: 'All good.', changes: [] }; hold = true")
    p.click("text=Does it still fit me?")
    p.wait_for_selector(".replan .thinking")
    p.evaluate("hold = false")
    p.wait_for_selector("text=Your plan still fits")
    p.click("text=All right")
    # Without an answer nothing is lost, and trying again works.
    p.evaluate("reply = { code: 'offline', message: 'x' }")
    p.click("#courseTabs >> text=Contents")
    p.click("text=Does it still fit me?")
    p.wait_for_selector(".replan >> text=could not check the plan")
    p.evaluate("reply = " + IDEAS)
    p.click(".replan >> text=Try again")
    p.wait_for_selector(".replan >> text=Two in pictures")
    p.click("text=Keep it as it is")
    assert p.evaluate(PLAN) == ["Idea 4", "Idea 5", "Idea 6", "Idea 7"] and p.locator(".replan:visible").count() == 0
    # The reason stays with the new lesson and reaches its writer.
    p.evaluate("Courses.update('x', (c) => Replan.apply(c, Replan.read(" + IDEAS + ", c)))")
    p.locator("#map .stop").filter(has_text="Two in pictures").evaluate("b => b.click()")
    p.wait_for_selector("#stopCard >> text=In your plan because: You mixed up one and two.")
    p.evaluate("asked.length = 0")
    p.click("#stopCard >> text=Write it now")
    p.wait_for_function("asked.some((r) => r.system.startsWith('You write lessons') && r.prompt.includes('planned_because'))")
    assert not errors, errors

    # On a phone it fits below the finished lesson.
    p, errors = page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
    p.evaluate("reply = " + IDEAS)
    p.evaluate("hold = false")
    learn(p)
    p.wait_for_selector(".finish .replan:visible h3")
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not errors, errors
    browser.close()
print("The plan adapts passed")
