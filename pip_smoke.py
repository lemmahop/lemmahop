"""Pip answers beside the lesson and stops when the learner has got it."""
import english
import shelf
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


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=Path(__file__).parent / "ui"))
Thread(target=server.serve_forever, daemon=True).start()
TUTOR = """(()=>{
  window.calls=[];window.say='Look at the sum first.';
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='tutor'){calls.push(data.request);return {answer:say,data:null,usage:{input:1,output:1}}}
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    return null}}};
})()"""
LESSON = {"id": "a", "name": "Means", "can": "find a mean", "steps": [
    {"type": "check", "kind": "number", "prompt": "What is the mean of 2 and 4?", "answer": 3, "why": "6 shared by 2.", "hint": "Add them."},
    {"type": "check", "kind": "number", "prompt": "What is the mean of 1 and 9?", "answer": 5, "why": "10 shared by 2.", "hint": "Add them."},
    {"type": "check", "kind": "explain", "prompt": "Say what a mean is.", "points": ["The sum shared equally"], "answer": "The sum shared equally.", "why": "That is all."}], "cards": []}
DONE = "#dock .starters .done"


def ask(p, text, reply):
    p.evaluate("(t) => (say = t)", reply)
    n = p.evaluate("calls.length")
    p.fill("#askForm textarea", text)
    p.press("#askForm textarea", "Enter")
    p.wait_for_function("(n) => calls.length > n && !document.querySelector('#talk .thinking') && document.querySelector('#dock .starters').innerText !== 'Stop'", arg=n)
    prompt = p.evaluate("calls.at(-1).prompt")
    return json.loads(prompt.split("\n")[1]), "This reply has no question" in prompt


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    for options in ({"viewport": {"width": 1280, "height": 860}}, {"viewport": {"width": 390, "height": 844}, "has_touch": True, "is_mobile": True}):
        p = browser.new_context(reduced_motion="reduce", **options).new_page()
        p.set_default_timeout(8000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.add_init_script(TUTOR)
        p.goto(f"http://127.0.0.1:{server.server_port}/")
        shelf.examples(p)
        p.evaluate("""(lesson) => { const c = Courses.get('learning'), t = Courses.lessons(c)[0];
          window.MEAN = Object.assign(t, lesson, { id: t.id });
          App.go('lesson', { course: 'learning', lesson: t.id, fresh: true }) }""", LESSON)
        p.wait_for_selector("text=mean of 2 and 4")
        p.click("#askPip")
        assert p.locator(DONE).count() == 0, "There is nothing to be done with yet"
        sent, stop = ask(p, "Give me a hint", "Two numbers share a sum. What is that sum?")
        assert sent["questions_you_asked"] == 0 and not stop
        # Pip has asked once. The next reply may not ask again, however the talk goes on.
        sent, stop = ask(p, "Mhmm, 6", "Then share 6 equally between the two.")
        assert sent["questions_you_asked"] == 1 and stop and len(sent["conversation"]) == 1
        assert ask(p, "ok", "That is all you need.")[1]
        # The learner ends the talk and is back in the question.
        assert p.inner_text(DONE) == "Got it, back to the question"
        n = p.evaluate("calls.length")
        p.click(DONE)
        assert p.locator("#dock").is_hidden() and p.evaluate("calls.length") == n
        assert p.evaluate("document.activeElement.closest('.check') !== null"), "The cursor waits in the question"
        p.keyboard.type("3")
        p.keyboard.press("Enter")
        p.wait_for_selector("text=6 shared by 2.")
        # An answered question is no reason to be silent, and the next one starts fresh.
        p.click("#askPip")
        assert p.locator(DONE).count() == 0
        sent, stop = ask(p, "Why?", "Because a mean shares equally.")
        assert "questions_you_asked" not in sent and not stop and p.locator(DONE).count() == 0
        p.click("[aria-label='Close Pip']")
        p.click("#deck .primary")
        p.wait_for_selector("text=mean of 1 and 9")
        p.click("#askPip")
        assert p.locator(DONE).count() == 0
        sent, stop = ask(p, "Give me a hint", "Add them.")
        assert sent["questions_you_asked"] == 0 and not stop and p.locator(DONE).count() == 1
        assert not errors, errors
    browser.close()
print("Pip passed")
