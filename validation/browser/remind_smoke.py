"""The daily reminder: off until somebody wants it, a calendar of what will be due, quiet on days that need none."""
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
SYSTEM = """(()=>{
  if(window.origin==='null')return;
  window.told=[];window.fail='';
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {};
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    if(cmd==='reminder_possible')return !localStorage.getItem('impossible');
    if(!cmd.startsWith('reminder'))return null;
    if(fail)throw fail;
    told.push([cmd,data]);return null;}}};
})()"""
# Due on Monday morning, on Wednesday and far in the future.
COURSE = """() => {
  const day = 86400000, now = Date.now(),
    lesson = (id) => ({ ...structuredClone(Courses.bundled('chance')).areas[0].lessons[0], id, name: 'Idea ' + id, can: 'use it', concept: 'Idea ' + id, requires: [], cards: [], steps: [{ type: 'text', text: 'Seven.' }] }),
    card = (s, due) => ({ s, d: 5, last: now - 3 * day, due, reps: 1, lapses: 0, top: 1 });
  Courses.add({ id: 'x', name: 'X', pages: [], done: ['a', 'b', 'c'], evidence: {},
    memory: { a: card(3, now - 1), b: card(5, now + 2 * day), c: card(900, now + 300 * day) },
    areas: [{ source: 'p', name: 'First', biome: 'alpine', lessons: [lesson('a'), lesson('b'), lesson('c')] }] });
}"""

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    p = browser.new_context(reduced_motion="reduce", viewport={"width": 390, "height": 844}, timezone_id="Europe/Berlin").new_page()
    p.set_default_timeout(30000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    # The clocks change on Sunday, 29 March 2026.
    p.clock.install(time=datetime.fromisoformat("2026-03-23T09:00:00+01:00"))
    p.add_init_script(SYSTEM)
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    p.wait_for_function("!!window.Courses")
    p.evaluate(COURSE)
    told = lambda: p.evaluate("told")
    wait = lambda: p.clock.run_for(4000)

    # --- nobody is reminded without asking for it
    wait()
    assert told() == []
    p.click("#gear")
    p.click("#reminderSettings")
    assert not p.is_visible("#reminder input[type=time]")
    p.click("#reminder >> text=Remind me once a day")
    p.wait_for_function("told.length === 1")
    plan = told()[0][1]["plan"]
    assert (plan["hour"], plan["minute"]) == (18, 0)
    # Every day has its own midnight, also the short one.
    days = plan["days"]
    dates = [p.evaluate("(t) => new Date(t).toLocaleString('sv')", d["from"]) for d in days]
    assert dates[0] == "2026-03-23 00:00:00" and dates[7] == "2026-03-30 00:00:00" and dates[-1] == "2026-04-20 00:00:00", dates
    assert len(days) == 11 and days[6]["to"] - days[6]["from"] == 23 * 3600000
    assert days[0]["title"] == "One idea is waiting to be recalled"
    assert days[0]["text"] == "About 1 minute, beginning with “Idea a”.", days[0]
    assert days[2]["title"] == "2 ideas are waiting to be recalled"

    # --- another time, and one to look at
    p.fill("#reminder input[type=time]", "07:30")
    p.wait_for_function("told.length === 2")
    assert told()[1][1]["plan"]["hour"] == 7
    p.click("#reminder >> text=Show me one now")
    p.wait_for_selector("#reminder >> text=Sent.")
    assert told()[2][0] == "reminder_try"
    p.click("#reminder >> text=Done")

    # --- whoever has learned today hears nothing today
    p.evaluate("Courses.update('x', (c) => ({ ...c, evidence: { c: [{ time: Date.now(), type: 'recall', result: true }] } }))")
    wait()
    p.wait_for_function("told.length === 4")
    first = told()[3][1]["plan"]["days"][0]
    assert p.evaluate("(t) => new Date(t).getDate()", first["from"]) == 24
    # The same plan is not told twice.
    p.evaluate("Courses.update('x', (c) => ({ ...c, name: 'Y' }))")
    wait()
    assert len(told()) == 4
    # A start tells it again, because the days have moved on.
    p.reload()
    p.wait_for_function("!!window.Courses")
    wait()
    p.wait_for_function("told.length === 1")

    # --- a system that refuses, and off again
    p.evaluate("fail = 'no scheduler'")
    p.click("#gear")
    p.click("#reminderSettings")
    p.fill("#reminder input[type=time]", "08:00")
    p.wait_for_selector("#reminder >> text=no scheduler")
    assert not p.is_checked("#reminder input[type=checkbox]")
    p.evaluate("fail = ''")
    p.click("#reminder >> text=Remind me once a day")
    p.wait_for_function("told.length === 2")
    p.click("#reminder >> text=Remind me once a day")
    p.wait_for_function("told.at(-1)[1].plan === null")
    p.click("#reminder >> text=Done")
    p.evaluate("localStorage.setItem('impossible', 1)")
    p.reload()
    p.wait_for_function("!!window.Courses")
    p.click("#gear")
    assert not p.is_visible("#reminderSettings")
    assert not errors, errors
    browser.close()
server.shutdown()
print("remind smoke passed")
