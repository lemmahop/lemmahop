"""Explaining a path to Lemma: she moves on, Pip explains mistakes, open topics are named, talks are kept."""
import english
import shelf
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import shutil

from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=Path(__file__).parent / "ui"))
Thread(target=server.serve_forever, daemon=True).start()

# The test sets the next replies. Every request is kept.
TUTOR = """(()=>{
  window.calls=[];window.replies=[];
  localStorage.getItem('lemmahop-studio-1')||localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='tutor'){calls.push(data.request);const value=replies.shift();if(!value)throw {code:'failed',message:'No reply'};return {answer:JSON.stringify(value),data:value,usage:{input:1,output:1}}}
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    return null}}};
})()"""


def fits(p):
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")


def tell(p, text, *replies):
    p.evaluate("r=>{calls.length=0;replies=r}", list(replies))
    p.fill("#teach textarea", text)
    p.keyboard.press("Enter")
    p.wait_for_selector(f"#teach .prose:has-text('{replies[-1]['say']}')")
    return p.evaluate("calls.map(c=>JSON.parse(c.prompt.slice(c.prompt.indexOf('{'),c.prompt.lastIndexOf('}')+1).split('\\n')[0]))")


def main(p):
    p.wait_for_function("Tutor.ready()")
    p.evaluate("""()=>{const a=Courses.bundled('chance').areas[0];
      Courses.update('chance',c=>({...c,done:a.lessons.map(t=>t.id)}));App.go('teach',{course:'chance',path:a.source})}""")
    names = p.evaluate("Courses.bundled('chance').areas[0].lessons.map(t=>t.name)")
    n = len(names)

    def reply(say, about, covered=(), note=""):
        return {"covered": [i in covered for i in range(n)], "note": note, "about": about, "say": say}

    assert p.is_hidden("#topics")
    data = tell(p, "It learns a rule", reply("Which rule?", 1))
    assert data[0]["let_go"] == [] and data[0]["asked_before"] == []
    # Still wrong after one question: Pip explains exactly that.
    data = tell(p, "Any rule", reply("Can you say that yourself?", 1, note="Not any rule. It fits the examples."))
    assert data[0]["asked_before"] == [1] and data[0]["let_go"] == []
    assert p.inner_text("#teach .pipSays").strip() == "Not any rule. It fits the examples."
    # Twice is enough. A third question about the same point is sent back.
    data = tell(p, "Hm", reply("And that rule?", 1), reply("What about the second thing?", 2))
    assert len(data) == 2 and data[0]["let_go"] == [1]
    assert not p.locator("#teach .prose:has-text('And that rule?')").count()
    # By now the open topics have names. A tap asks about one.
    assert p.locator("#topics button.chip").count() == n and names[2] in p.inner_text("#topics")
    fits(p)
    tell(p, "Second thing explained", reply("Oh nice", 3, covered=[1]))
    assert p.locator("#topics button.chip").count() == n - 1 and names[1] in p.inner_text("#topics .chip.known")
    p.click(f"#topics button.chip:has-text('{names[0]}')")
    # The learner chose the topic, so one more question about it is fine.
    data = tell(p, "Now I know", reply("So it fits the examples", 3, covered=[0]))
    assert 1 in data[0]["asked_before"] and 1 not in data[0]["let_go"]
    # Leaving does not lose the conversation.
    p.click("#back")
    p.evaluate("App.go('teach',{course:'chance',path:Courses.bundled('chance').areas[0].source})")
    p.wait_for_selector("#teach button:text-is('Start over')")
    assert "Second thing explained" in p.inner_text("#teach") and p.locator("#topics .chip.known").count() == 2
    assert p.locator("#teach .pipSays").count() == 1
    # The review can add stones but not take away what Lemma has understood.
    p.evaluate("n=>{replies=[{points:Array.from({length:n},(_,i)=>i===2?'partly':'no'),best:'',next:'Look at the third.',misconception:''}]}", n)
    p.click("#teach button:text-is('Finish')")
    p.wait_for_selector("#teach .finish")
    assert f"2 of {n} stones" in p.inner_text("#teach .finish") and "One more was halfway there" in p.inner_text("#teach .finish")
    fits(p)
    # A finished conversation can be read later. The next one starts fresh.
    p.click("#back")
    p.evaluate("App.go('teach',{course:'chance',path:Courses.bundled('chance').areas[0].source})")
    p.click("#teach .lastTalk summary")
    assert "You: Second thing explained" in p.inner_text("#teach .lastTalk") and "Pip: Not any rule" in p.inner_text("#teach .lastTalk")
    assert p.is_hidden("#topics")
    # Whoever stops early first sees what is still open.
    p.click("#teach button:text-is('That is all I know')")
    assert p.is_visible("#topics") and not p.locator("#teach .finish").count()
    p.click("#teach button:text-is('Finish')")
    p.wait_for_selector("#teach .finish")


for width in (390, 1180):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        p = browser.new_page(viewport={"width": width, "height": 844}, reduced_motion="reduce")
        p.set_default_timeout(5000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.add_init_script(TUTOR)
        p.goto(f"http://127.0.0.1:{server.server_port}/")
        shelf.examples(p)
        main(p)
        assert not errors, errors
        browser.close()
print("Lemma passed")
