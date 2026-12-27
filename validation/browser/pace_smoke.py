"""Too easy and too hard: prove it with the hardest question, or get a smaller step from Pip first."""
import english
import shelf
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
  window.calls=[];window.doubt='';window.hold=false;
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  const answer=async r=>{
    calls.push(r);
    while(hold)await new Promise(r=>setTimeout(r,20));
    if(r.system.startsWith('Somebody works through'))return {steps:[{type:'text',text:'Think of two pencils on a table.'},{type:'check',kind:'number',prompt:'How many pencils are there?',answer:2,why:'One and one.',hint:'Count them.'}]};
    if(r.system.startsWith('You test'))return {errors:[],checks:[{step:2,answer:'2',doubt}]};
    throw {code:'failed',message:'Not today'}};
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='tutor'){const value=await answer(data.request);return {answer:JSON.stringify(value),data:value,usage:{input:1,output:1}}}
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    return null}}};
})()"""
LESSON = "Courses.lessons(Courses.get('chance'))[2]"
HARDEST = f"Lesson.steps({LESSON}).filter(s => s.type === 'check' && !s.guess).at(-2)"


def start(p):
    p.evaluate("App.go('today')")
    p.evaluate(f"App.go('lesson', {{ course: 'chance', lesson: {LESSON}.id, fresh: true }})")
    p.wait_for_selector("#tooEasy")


def answer(p, right=True):
    """Answer the open question, whatever its kind is."""
    s = p.evaluate("(() => { const s = Player.context().open; return s && { ...s } })()")
    box = p.locator("#lesson .check:not(details)").last
    if s["kind"] == "choice":
        text = s["options"][s["correct"] if right else (s["correct"] + 1) % len(s["options"])]["text"]
        options = box.locator(".option")
        shown = p.evaluate("(texts) => texts.map(t => { const d = document.createElement('div'); d.append(Blocks.prose(t)); return d.textContent.trim() })", [text])[0]
        for i in range(options.count()):
            if shown in options.nth(i).text_content():
                return options.nth(i).click()
        raise AssertionError(text)
    if s["kind"] == "number":
        box.locator("input").fill(str(s["answer"] if right else s["answer"] + 777))
    elif s["kind"] == "sort":
        for item in s["items"]:
            row = box.locator(".sortItem").filter(has_text=item["text"])
            row.get_by_role("button", name=s["bins"][item["bin"]]).click()
    p.click("#deck .primary")


def steps(p):
    return p.locator("#lesson .steps > .step").count()


def now(p):
    """The step the page shows last. Options are shuffled, so only the question counts."""
    return p.evaluate("(() => { const s = [...document.querySelectorAll('#lesson .steps > .step')].at(-1); return (s.querySelector('.prompt') || s).innerText })()")


def finish(p):
    p.fill("#lesson textarea", "Look at the closest example and copy its label.")
    p.click("#deck .primary")
    p.click(".grades button:has-text('Easy')")
    p.wait_for_selector("#lesson .finish")


def last_event(p):
    return p.evaluate(f"Courses.get('chance').evidence[{LESSON}.id].at(-1)")


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))

    def page(tutor):
        p = browser.new_context(reduced_motion="reduce", viewport={"width": 390, "height": 844}).new_page()
        p.set_default_timeout(30000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        if tutor:
            p.add_init_script(TUTOR)
        p.goto(f"http://127.0.0.1:{server.server_port}/")
        shelf.examples(p)
        return p, errors

    # --- without a tutor
    p, errors = page(False)
    hardest = p.evaluate(HARDEST + ".prompt")
    start(p)
    p.click("#tooHard")
    assert "Connect an AI" in p.inner_text(".pace")
    # Not solved: nothing is given away, and the lesson goes on at the same step.
    p.reload()
    start(p)
    first = p.inner_text("#lesson .step >> nth=0")
    p.click("#deck .primary")
    p.keyboard.press("+")
    assert p.locator("#lesson .steps > .step").first.inner_text() == first
    assert p.evaluate("Player.context().open.prompt") == hardest
    assert "The hardest question" in p.text_content("#lesson .step .kind >> nth=-1")
    assert "skip" in p.inner_text(".peek") and not p.locator("#hint, .pace").count()
    answer(p, right=False)
    assert "Not yet" in p.inner_text("#lesson") and not p.locator("#lesson .option.right").count()
    assert p.inner_text("#deck .primary").startswith("Back to the lesson")
    p.click("#deck .primary")
    second = now(p)
    assert second != first and p.evaluate("Player.context().open === undefined")
    place = "JSON.parse(JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('lemmahop-lesson:')))).rows['p.' + localStorage['lemmahop-device']]).at"
    second_step = f"Lesson.steps({LESSON}).findIndex((s, i) => i && !(s.type === 'figure' || s.type === 'try'))"
    assert p.evaluate(place) == [p.evaluate(second_step), 0]
    # After a restart it is the same step, and the test left no trace.
    p.reload()
    p.evaluate(f"App.go('lesson', {{ course: 'chance', lesson: {LESSON}.id }})")
    p.wait_for_selector("#tooEasy")
    assert now(p) == second and steps(p) == 3
    # Solved: only the question from memory is left.
    p.click("#tooEasy")
    p.click("#unsure")
    p.click("#deck .primary")
    p.click("#tooEasy")
    answer(p)
    p.click("#deck .primary")
    assert "The lesson is hidden" in p.inner_text("#lesson")
    finish(p)
    event = last_event(p)
    assert event["p"] == 1 and (event["n"], event["k"]) == (1, 1) and event["result"], event
    assert not p.evaluate(f"Courses.get('chance').evidence[{LESSON}.id].some(e => !e.result)")
    assert p.evaluate(f"Courses.done(Courses.get('chance'), {LESSON}.id)")

    # Two right answers in a row and a longer way to go: the app offers it by itself.
    p.evaluate(f"""() => {{ const l = structuredClone({LESSON});
      l.steps.splice(-2, 0, {{ type: "text", text: "One more thought." }}, {{ type: "text", text: "And another one." }});
      Courses.update("chance", c => ({{ ...c, rewrites: {{ [l.id]: l }} }})) }}""")
    start(p)
    while p.locator(".pace.offer").count() == 0:
        if p.evaluate("!!Player.context().open"):
            answer(p)
        elif p.locator("#lesson .check:not(details):not(:has(.feedback)) .option").count():
            p.locator("#lesson .check:not(details):not(:has(.feedback)) .option").first.click()
        else:
            p.click("#deck .primary")
    assert "2 right in a row" in p.inner_text(".pace")
    shown = steps(p)
    p.click("#tooEasy")
    assert steps(p) == shown + 1 and p.evaluate("Player.context().open.prompt") == hardest
    assert not errors, errors

    # --- with Pip
    p, errors = page(True)
    start(p)
    p.click("#deck .primary")
    text = now(p)
    p.click("#tooHard")
    p.wait_for_selector("text=two pencils")
    asked = p.evaluate("JSON.parse(calls[0].prompt.split('\\n')[1])")
    assert asked["next"] and asked["seen"] and asked["lesson"]["name"]
    assert steps(p) == 3 and now(p) != text, "The hard step waits until later"
    p.click("#deck .primary")
    assert "A smaller step" in p.text_content("#lesson .step .kind >> nth=-1")
    assert p.evaluate(place) == [p.evaluate(second_step), 0]
    answer(p)
    p.click("#deck .primary")
    assert now(p) == text
    # A question the second reader doubts never appears.
    p.evaluate("doubt = 'Pens count as well.'")
    p.click("#tooHard")
    p.wait_for_function("document.querySelectorAll('#lesson .step.text').length > 2 && calls.length === 4")
    p.wait_for_timeout(100)
    p.click("#deck .primary")
    assert now(p) == text
    # Waiting can be stopped, and going on is always possible.
    p.evaluate("hold = true")
    p.click("#tooHard")
    p.click("text=Never mind")
    p.wait_for_selector("#tooHard")
    p.click("#tooHard")
    p.locator("#lesson .option:enabled").first.click()
    p.click("#deck .primary")
    p.evaluate("hold = false")
    p.wait_for_timeout(150)
    assert p.locator("text=two pencils").count() == 2
    # The next lessons are written for this pace.
    p.click("#tooEasy")
    answer(p)
    p.click("#deck .primary")
    p.evaluate("Tutor.ready = () => false")
    finish(p)
    assert last_event(p)["p"] == -1
    assert not errors, errors
    browser.close()
print("Pace passed")
