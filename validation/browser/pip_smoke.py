"""Pip answers beside the lesson and stops when the learner has got it."""
import english
import shelf
import base64
import json
import os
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
  window.calls=[];window.say='Look at the sum first.';
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='tutor'){calls.push(data.request);
      if(window.fail)throw window.fail;
      if(window.look){const send=(e)=>data.onEvent.onmessage(e);send({text:'Let me see.'});send({looking:look});
        await new Promise((go)=>(window.go=go));look=null;return {answer:say,pages:window.pages,data:null,usage:{input:1,output:1}}}
      return {answer:say,data:null,usage:{input:1,output:1}}}
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    return null}}};
})()"""
LESSON = {"id": "a", "name": "Means", "can": "find a mean", "steps": [
    {"type": "check", "kind": "number", "prompt": "What is the mean of 2 and 4?", "answer": 3, "why": "6 shared by 2.", "hint": "Add them."},
    {"type": "check", "kind": "number", "prompt": "What is the mean of 1 and 9?", "answer": 5, "why": "10 shared by 2.", "hint": "Add them."},
    {"type": "check", "kind": "explain", "prompt": "Say what a mean is.", "points": ["The sum shared equally"], "answer": "The sum shared equally.", "why": "That is all."}], "cards": []}
DONE = "#dock .starters .done"


def pdf(message):
    commands = f"BT /F1 10 Tf 12 200 Td ({message}) Tj ET\n"
    raw, offsets = b"%PDF-1.4\n", []
    objects = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>",
               "<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 300]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>",
               f"<</Length {len(commands)}>>\nstream\n{commands}endstream", "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"]
    for i, obj in enumerate(objects, 1):
        offsets.append(len(raw))
        raw += f"{i} 0 obj\n{obj}\nendobj\n".encode()
    pos = len(raw)
    raw += b"xref\n0 6\n0000000000 65535 f \n" + b"".join(f"{o:010} 00000 n \n".encode() for o in offsets)
    return raw + f"trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n{pos}\n%%EOF".encode()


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
        p.set_default_timeout(30000)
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
        # Pip looks something up. Only a page that the search found becomes a link.
        p.evaluate("""() => { look = 'mean age Germany'; pages = [{ url: 'https://example.org/age', title: 'Ages <b>' }, { url: 'https://example.org/unused', title: 'No' }];
          say = 'It is 44.6 years ([example.org](https://example.org/age?utm_source=x)). A [report](https://example.org/invented) agrees.' }""")
        p.fill("#askForm textarea", "How old are people?")
        p.press("#askForm textarea", "Enter")
        p.wait_for_selector("#talk .looking:has-text('Looking up “mean age Germany”')")
        assert "Let me see" not in p.inner_text("#talk")
        assert p.evaluate("calls.at(-1).research") is True and "search the web" in p.evaluate("calls.at(-1).system")
        p.evaluate("go()")
        p.wait_for_selector("#talk .sources")
        last = p.locator("#talk > div").last
        assert "It is 44.6 years1. A report agrees." in last.inner_text(), last.inner_text()
        assert last.locator("a").evaluate_all("(all) => all.map((a) => a.href)") == ["https://example.org/age"] * 2
        assert "Ages <b>" in last.inner_text() and "invented" not in last.inner_html()
        # A page without a title goes by its address, not by the site twice.
        names = p.evaluate("(all) => [...Sources.list(all).children].map((li) => li.textContent)", [{"url": "https://www.arxiv.org/pdf/2005.14165", "title": t} for t in ("", "arxiv.org", "www.arxiv.org", "Few-shot learners")])
        assert names == ["arxiv.org/pdf/2005.14165"] * 3 + ["Few-shot learners arxiv.org"], names
        if os.environ.get("SHOTS"):
            p.screenshot(path=f"{os.environ['SHOTS']}/pip-{options['viewport']['width']}.png")
        # The numbers mean nothing in the next question, and the notes keep the address.
        p.evaluate("pages = null")
        sent, _ = ask(p, "Ok", "Fine.")
        assert sent["conversation"][-1]["pip"] == "It is 44.6 years. A report agrees."
        p.locator("#talk button:text-is('Keep in my notes')").nth(-2).click()
        assert "44.6 years [1]" in p.input_value("#notes textarea") and "[1] Ages <b> https://example.org/age" in p.input_value("#notes textarea")
        # The service says no. Pip names the reason, and once the connection works again
        # the question goes out by itself.
        p.evaluate("fail = {code:'refused',message:'x',said:'Not today. (400)'}")
        p.fill("#askForm textarea", "Which one?")
        p.press("#askForm textarea", "Enter")
        p.wait_for_selector("#talk .notice:has-text('Claude refused the request: “Not today. (400)”')")
        assert p.locator("#talk .notice button").all_inner_texts() == ["Check the connection", "Try again"]
        assert p.locator("#toasts button").count() == 0
        p.click("#talk .notice .primary")
        p.evaluate("fail = null; say = 'The second.'")
        p.click("[data-way=claude] button:text-is('Try it')")
        p.click("[data-way=claude].done button:text-is('Go on')")
        p.wait_for_selector("#talk > div:last-child:has-text('The second.')")
        assert p.locator("#talk .me:has-text('Which one?')").count() == 1 and p.locator("#talk .notice").count() == 0
        # The course has a script. Pip gets the passages that fit and names the place.
        p.evaluate("""async (raw) => {
          const bytes = Uint8Array.from(atob(raw), (x) => x.charCodeAt(0)),
            text = '[Page 1] ' + 'A sum adds numbers up. '.repeat(30) + '\\n[Page 2] ' + 'The balance point of a seesaw is the mean. '.repeat(20);
          Courses.get('learning').pages = [await Material.save({ name: 'Script.pdf', text, original: new File([bytes], 'Script.pdf') })] }""", base64.b64encode(pdf("A seesaw in balance")).decode())
        sent, _ = ask(p, "Is a mean like a seesaw?", "Yes, it is the balance point [[1]].")
        assert sent["from_their_material"][0]["where"] == "Script.pdf · Page 2" and "picture_shows" not in sent, sent
        assert p.evaluate("calls.at(-1).system.includes('THEIR OWN MATERIAL') && !calls.at(-1).image")
        last = p.locator("#talk > div").last
        assert "balance point1." in last.inner_text() and last.locator(".sources").inner_text() == "Script.pdf · Page 2", last.inner_text()
        # A question about a drawing takes a picture of the page along.
        sent, _ = ask(p, "What does the figure with the seesaw show?", "A seesaw [[1]].")
        assert sent["picture_shows"] == "Script.pdf · Page 2" and p.evaluate("atob(calls.at(-1).image).slice(1, 4)") == "PNG"
        p.locator("#talk .cite button").last.click()
        p.wait_for_selector("#sourceReader canvas[aria-label='Script.pdf · Page 2']")
        if os.environ.get("SHOTS"):
            p.screenshot(path=f"{os.environ['SHOTS']}/place-{options['viewport']['width']}.png")
        p.click("#sourceReader [aria-label='Close']")
        # The material was removed. The answer stays, its place leads nowhere.
        p.evaluate("Courses.get('learning').pages = []")
        sent, _ = ask(p, "And now?", "Nothing else.")
        assert "from_their_material" not in sent
        assert not errors, errors
    browser.close()
print("Pip passed")
