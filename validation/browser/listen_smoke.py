"""Reading aloud: the steps of a lesson as they come, answers too, formulas in words, and a whole page on request."""
import english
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
# A system with voices that finishes a sentence when the test says so.
VOICES = """(()=>{
  if(window.origin==='null')return;
  window.heard=[];window.auto=true;let now=null;
  const all=[['Eva','de-DE',true],['Tom','en-US',true],['Tom Natural','en-GB',true],['Online Natural Premium','en-US',false]].map(([name,lang,localService])=>({name,lang,localService,default:name==='Tom'}));
  const end=()=>{const x=now;now=null;x?.onend?.()};
  window.finishLine=end;
  window.SpeechSynthesisUtterance=class{constructor(text){this.text=text}};
  Object.defineProperty(window,'speechSynthesis',{value:{getVoices:()=>localStorage.getItem('mute')?[]:all,addEventListener(){},cancel(){now=null},
    speak(x){now=x;heard.push([x.text,x.voice.name,x.rate]);if(auto)setTimeout(()=>now===x&&end(),5)}}});
})()"""
COURSE = """() => {
  const lesson = { ...structuredClone(Courses.bundled('chance')).areas[0].lessons[0], id: 'a', name: 'Idea a', can: 'use it', concept: 'Idea', requires: [], cards: [], steps: [
    { type: 'text', title: 'The rule', text: 'This is the rule that you need: $U = R \\\\cdot I$. It is **short**.' },
    { type: 'check', kind: 'choice', prompt: 'Which one is it?', options: [{ text: 'The first' }, { text: 'The second', why: 'That is the other one.' }, { text: 'The third', why: 'Not this one.' }], correct: 0, fixed: true, why: 'It is the first because of the rule.' },
    { type: 'example', title: 'An example', steps: [{ text: 'This is the first line.' }, { text: 'And that is the second line.' }] },
    { type: 'figure', kind: 'bars', title: 'The bars', bars: [{ label: 'Silent', value: 5 }, { label: 'Quiet', value: 7 }], caption: 'What the bars show.' },
    { type: 'text', text: 'Der Strom ist nicht die Spannung, und das ist wichtig.' },
    { type: 'check', kind: 'explain', prompt: 'Why is it so?', answer: 'So.', points: ['so'] }] };
  Courses.add({ id: 'x', name: 'X', pages: [], done: [], evidence: {}, areas: [{ source: 'p', name: 'First', biome: 'alpine', lessons: [lesson] }] });
}"""

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    p = browser.new_context(reduced_motion="reduce", viewport={"width": 390, "height": 844}).new_page()
    p.set_default_timeout(30000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.add_init_script(VOICES)
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    p.wait_for_function("!!window.Courses")
    p.evaluate(COURSE)
    texts = lambda: [x[0] for x in p.evaluate("heard")]
    until = lambda text: p.wait_for_function("(t) => heard.some((x) => x[0].includes(t))", arg=text)

    # --- off until somebody turns it on
    p.evaluate("App.go('lesson', { course: 'x', lesson: 'a' })")
    assert not texts() and p.get_attribute("#listen", "aria-pressed") == "false" and not p.is_visible("#pace")
    p.click("#listen")
    until("It is short.")
    assert texts()[0] == "The rule" and "U equals R times I." in " ".join(texts()), texts()
    # The best voice of the language of the lesson.
    assert {x[1] for x in p.evaluate("heard")} == {"Tom Natural"}
    p.wait_for_function("!document.querySelector('.spoken')")

    # --- it goes on with what comes next: a question with its options, the answer, the next line
    p.evaluate("heard.length = 0")
    p.click("#deck button.primary")
    until("The second")
    assert "Which one is it?" in texts() and "The first" in texts(), texts()
    assert not any("1" == x for x in texts())
    p.evaluate("heard.length = 0")
    p.click(".option >> text=The second")
    until("That is the other one.")
    assert "Which one is it?" not in texts()
    p.click(".option >> text=The first")
    until("It is the first because of the rule.")
    p.evaluate("heard.length = 0")
    p.click("#deck button.primary")
    until("This is the first line.")
    p.click("#deck button.primary")
    until("And that is the second line.")
    assert texts().count("This is the first line.") == 1

    # --- of a figure only what is written about it
    p.click("#deck button.primary")
    until("What the bars show.")
    assert texts()[-2:] == ["The bars", "What the bars show."], texts()

    # --- another speed counts at once, and the voice changes with the language
    p.click("#pace")
    p.click("#deck button.primary")
    until("wichtig")
    assert p.evaluate("heard.at(-1)")[1:] == ["Eva", 1.25]

    # --- leaving is silence
    p.evaluate("heard.length = 0; auto = false")
    p.evaluate("App.go('today')")
    p.evaluate("finishLine()")
    assert texts() == []

    # --- a page that was read before is read from the top, on request, and marks its place
    p.evaluate("Courses.update('x', (c) => ({ ...c, done: ['a'] })); App.go('lesson', { course: 'x', lesson: 'a', read: true })")
    assert texts() == []
    p.keyboard.press("l")
    p.wait_for_selector(".spoken >> text=The rule")
    assert p.get_attribute("#listen", "aria-pressed") == "true"
    p.evaluate("finishLine()")
    p.wait_for_function("document.querySelectorAll('.spoken').length === 1 && heard.length === 2")
    p.keyboard.press("l")
    assert p.get_attribute("#listen", "aria-pressed") == "false" and not p.query_selector(".spoken")

    # --- every button stays in view, also next to an open panel
    p.click("#listen")
    for width in (360, 780, 1000, 1240, 1300):
        p.set_viewport_size({"width": width, "height": 800})
        for docked in (False, True):
            p.evaluate("(on) => document.body.classList.toggle('docked', on)", docked)
            assert p.evaluate("""() => { const d = document.querySelector('#deck').getBoundingClientRect().right;
              return [...document.querySelectorAll('#deck button')].every((b) => b.getBoundingClientRect().right <= d) }"""), (width, docked)
    p.set_viewport_size({"width": 390, "height": 844})
    p.evaluate("document.body.classList.remove('docked')")

    # --- no voice for the language: it says so and stays off
    p.evaluate("""() => { const l = structuredClone(Courses.get('x').areas[0].lessons[0]); l.id = 'f';
      l.steps = [{ type: 'text', text: 'Le courant est dans la boucle et il ne sort pas du circuit.' }];
      Courses.update('x', (c) => ({ ...c, areas: [{ ...c.areas[0], lessons: [...c.areas[0].lessons, l] }] })) }""")
    p.evaluate("heard.length = 0; localStorage.removeItem('lemmahop-listen')")
    p.reload()
    p.wait_for_function("!!window.Courses")
    p.evaluate("App.go('lesson', { course: 'x', lesson: 'f', read: true })")
    p.click("#listen")
    p.wait_for_selector("#toasts >> text=no voice that speaks French")
    assert texts() == [] and p.get_attribute("#listen", "aria-pressed") == "false"

    # --- the app on Linux has the voices of the desktop
    p.add_init_script("""if (window.origin !== 'null' && localStorage.getItem('linux')) {
      window.asked = []; window.over = null;
      window.__TAURI__ = { core: { Channel: class {}, invoke: async (cmd, data) => {
        if (cmd === 'tutor_tools') return {};
        if (cmd === 'identity') return data.action === 'bundled' ? false : 'none';
        if (cmd === 'voices') return [{ name: 'French (Belgium)', lang: 'fr-be', module: 'espeak-ng' }, { name: 'French', lang: 'fr', module: 'espeak-ng' }, { name: 'kal', lang: 'en', module: 'flite' }];
        if (cmd === 'say' || cmd === 'hush') asked.push([cmd, data?.name, data?.speed]);
        if (cmd === 'say') return new Promise((r) => { over = r; });
        return null; } } };
    }""")
    p.evaluate("localStorage.setItem('linux', 1)")
    p.reload()
    p.wait_for_function("!!window.Courses")
    p.evaluate("App.go('lesson', { course: 'x', lesson: 'f', read: true })")
    p.click("#listen")
    p.wait_for_function("asked.length === 1")
    assert p.evaluate("asked[0]") == ["say", "French", 1]
    p.click("#listen")
    p.wait_for_function("asked.at(-1)[0] === 'hush'")
    p.evaluate("over()")
    assert p.evaluate("asked.length") == 2
    p.evaluate("localStorage.removeItem('linux')")

    # --- without a voice there is no button
    p.evaluate("localStorage.setItem('mute', 1)")
    p.reload()
    p.wait_for_function("!!window.Courses")
    p.evaluate("App.go('lesson', { course: 'x', lesson: 'a', read: true })")
    p.wait_for_selector("#calc")
    assert not p.is_visible("#listen") and not p.is_visible("#pace")
    assert not errors, errors
    browser.close()
server.shutdown()
print("listen smoke passed")
