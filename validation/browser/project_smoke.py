"""At the end of a course the learner makes something of their own. Pip suggests, runs the notebook and looks at it."""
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
  window.asked=[];window.gone=new Set();window.hold=false;window.reply=null;
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    if(cmd==='tutor_cancel'){gone.add(data.id);return null}
    if(cmd!=='tutor')return null;
    // Pip also writes new questions for the next recall. This is not about them.
    if(data.request.system.startsWith('You write recall questions'))throw {code:'failed',message:'Not today'};
    asked.push(data.request);
    while(hold&&!gone.has(data.request.id))await new Promise(r=>setTimeout(r,20));
    if(gone.has(data.request.id))throw {code:'cancelled',message:''};
    if(reply.code)throw reply;
    return {answer:JSON.stringify(reply),data:reply,usage:{input:1,output:1}}}}};
})()"""
COURSE = """() => {
  const row = (n) => ({ id: 't' + n, name: 'Idea ' + n, can: 'use idea ' + n }),
    steps = [{ type: 'text', text: 'One and one is two.' }, { type: 'check', kind: 'number', prompt: 'One and one?', answer: 2, why: 'Two.' },
      { type: 'check', kind: 'explain', prompt: 'Why?', answer: 'Counting.', points: ['you count'] }],
    full = (n) => ({ ...structuredClone(Courses.bundled('chance')).areas[0].lessons[0], ...row(n), concept: 'Idea ' + n, requires: [], steps, cards: [] }),
    quiz = (time) => ({ time, type: 'quiz', result: true, n: 4, k: 3 });
  Courses.add({ id: 'x', name: 'Count well', pages: [], done: ['t1', 't2', 't3', 't4'], target: { goal: 'Count my money' },
    evidence: { t1: [quiz(1)], t2: [quiz(2)], t3: [quiz(3)], t4: [quiz(4)] },
    areas: [{ source: 'p', name: 'P', biome: 'alpine', lessons: [1, 2, 3, 4, 5].map(full) }] });
}"""
IDEAS = """{ ideas: [
  { title: 'Where my money goes', task: 'Write a report about **your** month.', kind: 'code', steps: ['It adds up a list', 'It prints one total per shop', 'It works for a second month'], starter: 'spent = [3, 4]' },
  { title: 'A letter', task: 'Explain counting to a friend.', kind: 'text', steps: ['It has an example', 'It names one mistake'] },
  { title: 'Broken', task: 'Broken start.', kind: 'code', steps: ['a', 'b'], starter: 'print(' }] }"""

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

    sent = lambda p: json.loads(p.evaluate("asked.at(-1).prompt").split("\n")[1])
    project = lambda p: p.evaluate("Courses.get('x').project")

    p, errors = page()
    # The last lesson leads to the certificate, and to something of one's own.
    p.evaluate("App.go('lesson', { course: 'x', lesson: 't5', fresh: true })")
    p.click("#deck .primary")
    p.fill("#lesson input", "2")
    p.click("#deck .primary")
    p.click("#deck .primary")
    p.click("#unsure")
    p.click(".grades button:has-text('Got it')")
    p.click(".finish >> text=Make something with it")
    p.wait_for_selector("h1:text-is('A project of your own')")
    assert "You have learned" not in p.inner_text("#project")
    # Nothing is sent before the learner asks for it.
    assert not p.evaluate("asked.length")
    p.evaluate("reply = " + IDEAS)
    p.click("text=Suggest three projects")
    p.wait_for_selector(".idea")
    data = sent(p)
    assert data["goal"] == "Count my money" and len(data["learned"]) == 5 and "Python" in data["can_run"], data
    assert p.locator(".idea").count() == 3 and "In the Python notebook" in p.locator(".idea").first.inner_text()
    stored = project(p)["ideas"]
    assert stored[0]["starter"] == "spent = [3, 4]" and "starter" not in stored[2], "A starter that does not run is left out"
    # They are still there after a restart.
    p.evaluate("App.go('today')")
    p.evaluate("App.go('course', { id: 'x' })")
    p.click("#courseTabs >> text=Contents")
    p.click(".ownProject")
    p.locator(".idea >> text=Take this one").first.click()
    p.wait_for_selector("h1:text-is('Where my money goes')")
    assert p.locator(".milestones input").count() == 3 and p.is_disabled("text=Show it to Pip")

    # The notebook starts with the task and belongs to the project alone.
    p.click("text=Open the notebook")
    p.wait_for_selector("#notebook .cm-content")
    assert "spent = [3, 4]" in p.inner_text("#notebook .cm-content") and "It prints one total per shop" in p.inner_text("#notebook")
    assert not p.is_visible("#newLab") and not p.is_visible("#labTutor")
    p.click("#notebook .cm-content")
    p.keyboard.press("Control+End")
    p.keyboard.type("\nprint(sum(spent))")
    p.wait_for_selector("#labStatus:has-text('Saved')")
    p.click("#leaveLab")
    p.wait_for_selector("text=Go on in the notebook")
    # Pip runs it and says what is there. The learner sees what is happening.
    p.evaluate("""reply = { seen: 'The total is 7.', next: 'Give every amount a shop.', steps: [{ step: 1, met: 'yes' },
      { step: 2, met: 'partly', note: 'Line 2 adds up everything.', look_again: 'Idea 2' }, { step: 3, met: 'no', note: 'Only one month.' }] }; hold = true""")
    p.click("text=Show it to Pip")
    p.wait_for_selector("text=Pip runs your notebook")
    p.wait_for_selector("text=Pip looks at your work")
    p.wait_for_function("asked.at(-1).system.startsWith('You are Pip') && asked.at(-1).prompt.includes('their_work')")
    data = sent(p)
    assert data["their_work"][1] == {"code": "spent = [3, 4]\nprint(sum(spent))", "printed": "7\n"} or data["their_work"][1]["printed"].strip() == "7", data["their_work"]
    p.evaluate("hold = false")
    p.wait_for_selector(".look")
    assert "The total is 7." in p.inner_text(".look") and "Give every amount a shop." in p.inner_text(".look")
    assert [s["done"] for s in project(p)["steps"]] == [True, False, False]
    assert "Line 2 adds up everything." in p.inner_text(".milestones")
    # An error is part of what Pip sees. Nothing hangs.
    p.evaluate("Courses.update('x', (c) => { const k = 'project-' + c.project.id, n = structuredClone(c.notebooks[k]); n[0].cells.push({ cell_type: 'code', source: '1/0' }, { cell_type: 'code', source: 'print(5)' }); return { ...c, notebooks: { [k]: n } } })")
    p.evaluate("asked.length = 0")
    p.click("text=Show it to Pip")
    p.wait_for_function("asked.length === 1")
    work = sent(p)["their_work"]
    assert "ZeroDivisionError" in work[2]["error"] and "_pyodide" not in work[2]["error"] and work[3]["not_run"], work
    p.wait_for_selector(".wait", state="detached")
    # A lesson that helps is one tap away.
    p.click(".milestones >> text=Idea 2")
    p.wait_for_selector("#lesson:not([hidden])")
    p.evaluate("App.go('course', { id: 'x' })")
    p.click("#ownProject")
    # When Pip cannot answer, the page says why and the work is still there.
    p.evaluate("reply = { code: 'offline', message: 'x' }")
    p.click("text=Show it to Pip")
    p.wait_for_selector("#project [role=alert]")
    # The learner may see a milestone differently. The last one finishes the project.
    p.locator(".milestones input").nth(1).check()
    assert "Line 2 adds up" not in p.inner_text(".milestones")
    p.locator(".milestones input").nth(2).check()
    p.wait_for_selector("text=Your project is done")
    p.click("text=See it on your certificate")
    label = p.get_attribute("#certificate canvas", "aria-label")
    assert "With the project Where my money goes" in label, label
    p.uncheck("#certificate >> label:has-text('Your project') >> input")
    assert "With the project" not in p.get_attribute("#certificate canvas", "aria-label")
    p.click("#certificate button[aria-label=Close]")
    p.locator(".milestones input").nth(2).uncheck()
    assert "finished" not in project(p)

    # Another project, this time an own idea that is not about code.
    p.click("text=Another project")
    p.click("text=Delete and start another")
    p.wait_for_selector(".idea")
    assert p.evaluate("Object.keys(Courses.get('x').notebooks).length") == 0
    p.evaluate("reply = { ideas: [{ title: 'Teach my sister', task: 'Teach her to count.', kind: 'text', steps: ['She counts to ten', 'You wrote down one mistake'] }] }")
    p.fill(".ownIdea textarea", "I want to teach my sister")
    p.click("text=Plan it with Pip")
    p.wait_for_selector("h1:text-is('Teach my sister')")
    assert sent(p)["own_idea"] == "I want to teach my sister" and sent(p)["already_suggested"][0] == "Where my money goes"
    p.fill("#project .work", "She counted to ten.")
    p.evaluate("reply = { seen: 'She can count.', next: '', steps: [{ step: 1, met: 'yes' }, { step: 2, met: 'no', note: 'No mistake yet.' }] }; hold = true")
    p.click("text=Show it to Pip")
    p.wait_for_selector("text=Pip looks at your work")
    # Writing goes on while Pip reads, and nothing gets lost.
    p.click("#project .work")
    p.keyboard.press("Control+End")
    p.keyboard.type(" She forgot seven.")
    p.evaluate("hold = false")
    p.wait_for_selector(".look")
    p.keyboard.type(" Twice.")
    p.wait_for_function("Courses.get('x').project.text === 'She counted to ten. She forgot seven. Twice.'")
    assert sent(p)["their_work"] == "She counted to ten."
    # Stopping leaves everything as it was.
    p.evaluate("hold = true")
    p.click("text=Show it to Pip")
    p.click("#project .wait >> text=Stop")
    p.wait_for_selector(".wait", state="detached")
    p.evaluate("hold = false")
    assert p.locator("#project [role=alert]").count() == 0 and [s["done"] for s in project(p)["steps"]] == [True, False]
    assert not errors, errors

    # A phone, before the course is finished.
    p, errors = page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
    p.evaluate("reply = " + IDEAS)
    p.evaluate("App.go('project', { course: 'x' })")
    assert "You have learned 4 of 5 lessons" in p.inner_text("#project")
    p.click("text=Suggest three projects")
    p.wait_for_selector(".idea")
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
    p.locator(".idea >> text=Take this one").nth(1).click()
    p.wait_for_selector("#project .work")
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not errors, errors
    browser.close()
print("A project of one's own passed")
