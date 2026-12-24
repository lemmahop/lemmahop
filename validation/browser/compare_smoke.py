"""An answer in the learner's own words: the complete answer is there at once, Pip's marks come in, and nobody has to wait for them."""
import english
import shutil
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
# The stand-in for the tutor hands over the text in "said" piece by piece.
TUTOR = """(()=>{
  if(window.origin==='null')return;
  Object.assign(window,{said:'',fails:false,asked:0});
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    if(cmd!=='tutor')return null;
    if(!data.request.system.startsWith('You compare'))throw {code:'failed',message:'Not today'};
    asked++;
    for(let at=0;;await new Promise(r=>setTimeout(r,10))){
      if(fails)throw {code:'limit',message:''};
      if(said.length>at){data.onEvent.onmessage({json:said.slice(at)});at=said.length}
      try{const value=JSON.parse(said);return {answer:said,data:value,usage:{input:1,output:1}}}catch{}
    }}}};
})()"""
COURSE = """(() => {
  const explain = { type: 'check', kind: 'explain', prompt: 'Why is it warm in summer?', answer: 'The axis is tilted. The light falls steeply and the days are long.', points: ['The axis is tilted', 'The light falls steeply', 'The days are long'], why: 'x' };
  const choice = (n) => ({ type: 'check', kind: 'choice', prompt: 'Question ' + n, options: [{ text: 'Yes' }, { text: 'No', why: 'Look again.' }], correct: 0, why: 'It is so.' });
  const lesson = (id) => ({ id, name: 'Seasons ' + id, can: 'explain the seasons', steps: [{ type: 'text', text: 'Look at the sky.' }, explain, choice(1), choice(2), { ...explain, prompt: 'What makes the seasons?' }], cards: [explain] });
  return Courses.add({ name: 'Sky', areas: [{ source: 's', name: 'Sky', lessons: [lesson('one'), lesson('two')] }] }).id;
})()"""


def begin(work, width):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        p = browser.new_page(viewport={"width": width, "height": 780}, reduced_motion="reduce")
        p.set_default_timeout(10000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        p.add_init_script(TUTOR)
        p.goto(f"http://127.0.0.1:{server.server_port}/")
        course = p.evaluate(COURSE)
        p.evaluate("(course) => App.go('lesson', { course, lesson: 'one' })", course)
        p.click("#deck button:has-text('Continue')")
        p.fill("#lesson textarea", "The sun is closer in summer.")
        p.click("#deck button:has-text('Compare')")
        # Nothing of this waits for the tutor.
        p.wait_for_selector(".pipSays .thinking")
        assert "The light falls steeply and the days are long." in p.inner_text("#lesson") and p.evaluate("asked") == 1
        assert p.locator(".grades button:enabled").count() == 4 and p.locator(".grades .suggested").count() == 0
        assert p.locator("#deck .primary").count() == 0
        work(p, course)
        assert not errors, errors
        browser.close()


def together(p, _):
    """The learner waits. Marks, words and the suggestion come one after the other, and nothing jumps."""
    # Wherever the text is cut, what is read so far is the beginning of the whole.
    assert p.evaluate(r"""() => {
      const whole = { points: [true, false], grade: 3, feedback: 'A "quote", a \\\\ b, [ä] {😀}\nEnd', misconception: '' },
        text = JSON.stringify(whole).replace('ä', '\\u00e4');
      return [...text].every((_, n) => {
        const part = Tutor.partial(text.slice(0, n), true);
        return !part || (whole.feedback.startsWith(part.feedback || '') && [undefined, 3].includes(part.grade) && (part.points || []).every((x, i) => x === whole.points[i]));
      }) && Tutor.partial(text.slice(0, -20), true).feedback.length > 20 && Tutor.partial(text, true).grade === 3;
    }""")
    top = "document.querySelector('.grades').getBoundingClientRect().top"
    before = p.evaluate(top)
    p.evaluate("said = '{\"points\":[true,fal'")
    p.wait_for_selector(".points li[data-hit=yes]")
    assert p.locator(".points li[data-hit]").count() == 1
    p.evaluate("said = '{\"points\":[true,false,false],\"grade\":2,\"feedback\":\"The tilt is right.'")
    p.wait_for_selector(".pipSays:has-text('The tilt is right.')")
    assert p.locator(".points li[data-hit=no]").count() == 2 and p.locator(".grades .suggested").count() == 0
    p.evaluate("said += ' The distance does not matter.\",\"misconception\":\"Thinks the distance makes the seasons\"}'")
    p.wait_for_selector(".grades .suggested:has-text('Shaky')")
    assert "The distance does not matter." in p.inner_text(".pipSays") and p.locator(".pipSays .thinking").count() == 0
    assert abs(p.evaluate(top) - before) < 2, "The buttons moved"
    # The learner has the last word.
    p.click(".grades button:has-text('Got it')")
    p.wait_for_selector("#lesson:has-text('Question 1')")
    assert p.locator(".grades .suggested").inner_text().startswith("Got it")


def ahead(p, course):
    """The learner decides at once. What Pip finds later stays above and helps the next lessons."""
    p.click(".grades button:has-text('Shaky')")
    p.wait_for_selector("#lesson:has-text('Question 1')")
    y = p.evaluate("scrollY")
    p.evaluate("said = '{\"points\":[false,false,false],\"grade\":1,\"feedback\":\"The distance does not matter.\",\"misconception\":\"Thinks the distance makes the seasons\"}'")
    p.wait_for_selector(".pipSays:has-text('The distance does not matter.')")
    p.wait_for_function("(id) => JSON.stringify(Courses.get(id)).includes('Thinks the distance')", arg=course)
    assert p.evaluate("scrollY") == y and p.locator(".grades .suggested").inner_text().startswith("Shaky")
    p.locator("#lesson .option").first.click()
    p.wait_for_selector("#deck button:has-text('Continue')")


def failed(p, _):
    """The tutor cannot answer. The comparison is there anyway."""
    p.evaluate("fails = true")
    p.wait_for_selector(".pipSays:has-text('Compare it yourself this time.')")
    p.click(".grades button:has-text('Easy')")
    p.wait_for_selector("#lesson:has-text('Question 1')")


with ThreadPoolExecutor(3) as pool:
    for part in [pool.submit(begin, *x) for x in ((together, 1280), (ahead, 390), (failed, 390))]:
        part.result()
print("Comparing starts at once, marks come in, and the learner can go on without them")
