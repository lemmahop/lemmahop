"""The app stays open overnight and goes on with the new day by itself."""
import english
import shutil
from datetime import datetime
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
TUESDAY = datetime(2026, 11, 10, 21, 0)
# One lesson was learned on this evening, a second one is there for the next day.
COURSE = """() => {
  const like = Courses.bundled('chance').areas[0].lessons[0],
    row = (n) => ({ ...structuredClone(like), id: 't' + n, name: 'Idea ' + n, can: 'use idea ' + n, needs: [], requires: [], concept: 'Idea ' + n, cards: [] });
  Courses.add({ id: 'x', name: 'Night school', pages: [], done: [], evidence: {}, areas: [{ source: 'p', name: 'P', biome: 'alpine', lessons: [row(1), row(2)] }] });
  window.learn = (id) => Courses.update('x', (c) => ({ ...Journey.record({ ...c, done: [...c.done, id] }, id, true, 'quiz'),
    memory: { ...c.memory, [id]: Memory.advance(null, 3, Date.now()) } }));
  learn('t1');
}"""

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    p = browser.new_context(reduced_motion="reduce", viewport={"width": 1000, "height": 900}).new_page()
    p.set_default_timeout(15000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.clock.install(time=TUESDAY)
    p.add_init_script("if(window.origin!=='null')window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>cmd==='identity'?(data.action==='bundled'?false:'none'):null}}")
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    p.wait_for_function("!!window.Courses")
    p.evaluate(COURSE)
    p.evaluate("App.go('today')")
    p.clock.run_for(1000)
    today = "document.querySelector('#today').innerText"
    evening = p.evaluate(today)
    assert "Done for today" in evening and "Learned on 1 day" in evening, evening[:600]

    def later(hours):
        p.clock.fast_forward(int(hours * 3600000))
        p.clock.run_for(3000)
        return p.evaluate(today)

    # 0:30. Whoever learns now still learns in the evening before, and sees it there.
    assert "Done for today" in later(3.5)
    p.evaluate("learn('t2')")
    p.evaluate("App.go('today')")
    night = p.evaluate(today)
    assert "2 new lessons" in night and "Learned on 1 day" in night, night[:600]
    assert p.evaluate("Object.keys(Courses.get('x').activity)") == ["2026-11-10"]
    p.evaluate("Courses.update('x', (c) => ({ ...c, done: ['t1'] }))")

    # 4:30. Nobody touched the app, and the new day is there.
    morning = later(4)
    assert "Done for today" not in morning and "Start the lesson" in morning and "The next lesson in Night school" in morning, morning[:600]

    # The next morning finds an open dialog, and what is due comes as soon as it is closed.
    p.evaluate("document.body.append(Object.assign(document.createElement('dialog'), { id: 'over' })); document.querySelector('#over').showModal()")
    assert "Start the lesson" in later(24)
    p.evaluate("document.querySelector('#over').close()")
    p.clock.run_for(3000)
    assert "recall" in p.evaluate("document.querySelector('#today h1').innerText + document.querySelector('#today').innerText.slice(0, 200)").lower(), p.evaluate(today)[:600]

    # The map notices it as well.
    p.evaluate("Courses.update('x', (c) => ({ ...c, memory: { t1: { ...Memory.advance(null, 3, Date.now()), due: Memory.morning(Date.now(), 1) } } })); App.go('course', { id: 'x' })")
    p.click("#courseTabs >> text=Contents")
    assert "to recall" not in p.inner_text(".outline")
    later(24)
    assert "1 to recall" in p.inner_text(".outline"), p.inner_text(".outline")
    assert not errors, errors
    browser.close()
print("New day passed")
