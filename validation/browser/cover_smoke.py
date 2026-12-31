"""Every course has a card of its own: another landscape than its neighbours, its own thing, and how far it is."""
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
# A shape with more points than asked for is still a drawing.
TREE = {"cue": "A tree with doors", "layers": [["poly", "leaf", *[n for i in range(14) for n in (10 + i * 6, 20 + i % 2 * 60)]], ["box", "orange", 50, 85, 20, 30]]}
SETUP = """(()=>{
  if(window.origin==='null')return;
  window.asked=[];
  localStorage.setItem('lemmahop-device','d');
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    if(cmd!=='tutor')return null;
    const r=data.request;
    if(!r.system.startsWith('You draw small'))throw {code:'failed',message:'Not today'};
    const {lessons}=JSON.parse(r.prompt.split('\\n').find(l=>l.startsWith('{')));asked.push(lessons);
    const v={pictures:lessons.map(()=>(""" + json.dumps(TREE) + """))};
    return {answer:JSON.stringify(v),data:v,usage:{input:1,output:1}}}}};
})()"""
COURSES = """() => {
  const base = structuredClone(Courses.bundled('chance')).areas[0].lessons[0], layers = [['star', 'sun', 50, 50, 60]];
  for (let i = 0; i < 9; i++) {
    const lessons = [0, 1, 2, 3].map((k) => ({ ...base, id: 'l' + i + k, name: 'Idea ' + k, concept: 'c' + i + k, requires: [], scene: { cue: 'A star', layers } }));
    Courses.add({ id: 'same-' + i, name: 'Course ' + i, pages: [], done: i === 3 ? ['l30'] : [], evidence: {}, areas: [{ source: 'p', name: 'P', biome: 'alpine', lessons }],
      ...(i === 8 ? { plan: { device: 'd', about: 'Play the game', paths: [{ id: 'p', name: 'P', biome: 'alpine', lessons: lessons.map(({ id, name }) => ({ id, name, can: 'x', needs: [] })) }] } } : {}) });
  }
  App.go('today');
}"""
# The colour of the sky in the corner of each card.
SKIES = """() => [...document.querySelectorAll('#today .courseCard canvas')].map((c) => [...c.getContext('2d').getImageData(c.width - 3, 2, 1, 1).data].join())"""

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    p = browser.new_context(reduced_motion="reduce", viewport={"width": 1100, "height": 900}).new_page()
    p.set_default_timeout(15000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.add_init_script(SETUP)
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    p.wait_for_function("!!window.Courses")
    p.evaluate(COURSES)
    p.wait_for_function("document.querySelectorAll('#today .courseCard canvas').length === 10")
    p.wait_for_function("[...document.querySelectorAll('#today .courseCard canvas')].every((c) => c.getContext('2d').getImageData(5, 5, 1, 1).data[3] === 255)")
    skies = p.evaluate(SKIES)
    # Eight lands. Any seven courses in a row live in seven of them.
    for i in range(len(skies) - 6):
        assert len(set(skies[i : i + 7])) == 7, skies
    # Only a course that was begun shows how far it is.
    assert p.locator("#today .far").count() == 1
    bar = p.evaluate("(() => { const far = document.querySelector('#today .far'); return far.firstElementChild.getBoundingClientRect().width / far.getBoundingClientRect().width; })()")
    assert 0.24 < bar < 0.26, bar

    # A click on the picture opens the course, not only one on the words.
    picture = p.locator("#today .courseCard canvas").first.bounding_box()
    p.mouse.click(picture["x"] + picture["width"] / 2, picture["y"] + picture["height"] / 2)
    p.wait_for_selector("#today", state="hidden")
    p.evaluate("App.go('today')")
    p.wait_for_selector("#today .courseCard canvas")

    # The tutor draws one thing for the whole course, once. The others have no plan and keep their first lesson's.
    p.evaluate("Writer.pump()")
    p.wait_for_function("Courses.get('same-8').scenery?.course")
    assert p.evaluate("asked") == [[{"name": "Course 8", "idea": "Play the game", "whole_course": True}]], p.evaluate("asked")
    assert p.evaluate("Courses.get('same-8').scenery") == {"course": TREE} and not p.evaluate("Courses.get('same-7').scenery")
    p.evaluate("Writer.pump()")
    p.wait_for_timeout(400)
    assert p.evaluate("asked.length") == 1 and not errors, errors

    # Finished courses move to a shelf of their own, the latest first, and stay there after a restart.
    p.evaluate("""() => {
      for (const [id, days] of [['same-2', 40], ['same-5', 3]]) Courses.update(id, (c) => {
        const all = Courses.lessons(c).map((t) => t.id), time = Date.now() - days * 864e5;
        return { ...c, done: all, evidence: Object.fromEntries(all.map((t) => [t, [{ type: 'quiz', result: true, time }]])) };
      });
      App.go('today');
    }""")
    shelf = p.locator("#today .shelf .courseCard")
    assert [t.split("\n")[0] for t in shelf.locator(".open").all_inner_texts()] == ["Course 5", "Course 2"], shelf.all_inner_texts()
    assert "Completed on" in shelf.first.inner_text() and shelf.locator(".far").count() == 0
    # Its recalls are still due, and the card still says so.
    assert "4 due" in shelf.last.inner_text(), shelf.last.inner_text()
    going = p.locator("#today .cards:not(.shelf) .courseCard .open strong").all_inner_texts()
    assert len(going) == 8 and not {"Course 5", "Course 2"} & set(going), going
    p.click("#today [aria-label='Certificate · Course 5']")
    p.wait_for_selector("#certificate[open]")
    p.click("#certificate [aria-label=Close]")
    # The course grows. So it goes on, and leaves the shelf.
    p.evaluate("""() => { Courses.update('same-5', (c) => ({ ...c, areas: [...c.areas, { source: 'new', name: 'More', lessons: [{ ...c.areas[0].lessons[0], id: 'extra', name: 'Extra' }] }] })); App.go('today'); }""")
    assert shelf.count() == 1 and not errors, errors
    browser.close()
print("Every course has a card of its own")
