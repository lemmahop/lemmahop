"""One lesson on two devices at the same time: the place, the answers, and what is still being typed."""
import english
from saves import news
import json
import shelf
import shutil
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Condition, Thread
from playwright.sync_api import sync_playwright

# What the account has. Both devices ask the same server, as if Any were that fast.
rows, talk, bell = {}, [], Condition()
# The space in Any where the records are.
home = ["private"]
progress = {"rows": {}, "note": "", "version": None, "clock": 0}


class Any(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_POST(self):
        r = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        op, reply = r["op"], None
        with bell:
            if op == "records":
                reply = {"home": home[0], "records": [{"id": i, "data": d} for i, (about, d) in rows.items() if about == r["about"]]}
            elif op == "record":
                for x in r["records"]:
                    rows[x["id"]] = (r["about"], x["data"])
                talk.append((r["about"], None))
                reply = {"home": home[0]}
            elif op == "typing":
                talk.append((r["about"], {"from": r["device"], "text": r["data"]}))
            elif op == "news":
                start = r["since"] if r["since"] >= 0 else len(talk)
                if start >= len(talk):
                    bell.wait(1)
                reply = {"next": len(talk), "news": [n for about, n in talk[start:] if about == r["about"]]}
            elif op == "resume":
                reply = {"version": progress["version"], "note": progress["note"], **news(progress["rows"], r)}
            elif op == "checkpoint":
                if progress["version"] != r["version"]:
                    reply = {"error": "Changed elsewhere"}
                else:
                    progress["clock"] += 1
                    progress["rows"][r["device"]] = r["progress"]
                    if r["note"] != progress["note"]:
                        progress.update(note=r["note"], version=f"v{progress['clock']}" if r["note"] else None)
                    reply = {"version": progress["version"]}
                    talk.append(("progress", None))
            bell.notify_all()
        body = json.dumps(reply).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Any, directory="ui"))
server.daemon_threads = True
Thread(target=server.serve_forever, daemon=True).start()
APP = """(()=>{
  localStorage['lemmahop-connection-v1'] ??= JSON.stringify({port:21000,account:'me',network:'net',space:'s',name:'Study',managed:false});
  window.off = window.mute = false;
  const ask = async (r) => { if (off || (mute && ['record','typing'].includes(r.op))) throw 'Cannot reach Any on port 21000.';
    const a = await (await fetch('/any', {method:'POST', body: JSON.stringify(r)})).json(); if (a?.error) throw a.error; return a };
  let turn = 0;
  window.__TAURI__ = { core: { Channel: class {}, invoke: async (cmd, data) => {
    if (cmd === 'leave_lesson') { turn++; return null }
    if (cmd === 'watch') { let since = -1; for (;;) { const r = await ask({op:'news', about:'progress', since}); if (since < 0 || r.news.length) data.onEvent.onmessage(null); since = r.next } }
    if (cmd === 'watch_lesson') { const mine = ++turn; let since = -1; const first = await ask({op:'news', about:'', since: -1}); since = first.next; data.onEvent.onmessage(null);
      while (mine === turn) { const r = await ask({op:'news', about:data.request.about, since}); since = r.next; if (mine === turn) for (const n of r.news) data.onEvent.onmessage(n) } return null }
    if (cmd === 'workspace' && data.request.op === 'connect') return {account:'me',network:'net',spaces:[{id:'s',name:'Study',role:'owner'}]};
    if (cmd === 'workspace' && ['records','record','typing','resume','checkpoint'].includes(data.request.op)) return ask(data.request);
    if (cmd === 'identity') return data.action === 'bundled' ? false : 'none';
    return null } } };
})()"""
STEPS = [
    {"type": "text", "text": "The first thought."},
    {"type": "check", "kind": "choice", "prompt": "Pick the good one", "options": [{"text": "good"}, {"text": "bad", "why": "No."}, {"text": "worse", "why": "No."}], "correct": 0, "why": "It is good."},
    {"type": "check", "kind": "gap", "prompt": "Two and two is ___.", "accept": ["four"], "why": "Count.", "hint": "Count."},
    {"type": "check", "kind": "order", "prompt": "Sort them", "items": ["one", "two", "three", "four"], "why": "As they count."},
    {"type": "text", "text": "The last thought."},
    {"type": "check", "kind": "explain", "prompt": "Say it yourself", "answer": "All of it.", "points": ["all"], "why": "Because."},
]
COURSE = {"id": "both", "name": "Both", "pages": [], "done": [], "areas": [{"source": "a", "name": "A", "lessons": [
    {"id": i, "name": n, "can": "Know it", "steps": STEPS} for i, n in (("one", "One"), ("two", "Two"), ("three", "Three"), ("four", "Four"))]}]}


def now(p):
    return p.evaluate("(() => { const s = [...document.querySelectorAll('#lesson .steps > .step')].at(-1); return s ? (s.querySelector('.prompt') || s).innerText : '' })()")


def shows(p, text):
    p.wait_for_function("(t) => { const s = [...document.querySelectorAll('#lesson .steps > .step')].at(-1); return s && s.textContent.includes(t) }", arg=text)


def go(p, lesson, **more):
    p.evaluate("(d) => App.go('lesson', d)", {"course": "both", "lesson": lesson, **more})


def press(p):
    p.click("#deck .primary:enabled")


GAP = "#lesson .gapLine input:enabled"
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))

    def device(width):
        p = browser.new_context(reduced_motion="reduce", viewport={"width": width, "height": 844}).new_page()
        p.set_default_timeout(10000)
        p.errors = []
        p.on("pageerror", lambda e: p.errors.append(str(e)))
        p.add_init_script(APP)
        p.goto(f"http://127.0.0.1:{server.server_port}/")
        p.wait_for_selector("#today button")
        return p

    a = device(1200)
    a.evaluate("(c) => Courses.add(c)", COURSE)
    a.wait_for_function("document.querySelector('#sync').textContent.startsWith('Saved in Any')")
    b = device(390)
    b.wait_for_function("Courses.get('both')")

    # Pressing on moves the other device along.
    for p in (a, b):
        go(p, "one")
        shows(p, "The first thought")
    assert not rows, rows
    press(a)
    shows(b, "Pick the good one")
    # An answer is there as well, with what was said about it, and it is not asked again.
    b.click("#lesson .option:has-text('good')")
    a.wait_for_selector("#lesson .feedback.right")
    assert a.locator("#lesson .option.right:has-text('good')").count() == 1 and "It is good" in a.inner_text("#lesson")
    assert a.evaluate("Player.context().open === undefined")
    press(a)
    shows(b, "Two and two")

    # Half an answer on the phone, the rest on the computer.
    b.locator(GAP).press_sequentially("fo", delay=20)
    a.wait_for_function(f"document.querySelector('{GAP}').value === 'fo'", timeout=3000)
    a.locator(GAP).press_sequentially("ur", delay=20)
    assert a.input_value(GAP) == "four"
    # The phone was used just now, so it takes the text over with the next save.
    b.wait_for_function(f"document.querySelector('{GAP}').value === 'four'")
    press(a)
    b.wait_for_selector("#lesson .feedback.right >> nth=-1")
    b.wait_for_function("document.querySelectorAll('#lesson .gapLine input:disabled').length === 1")
    press(b)
    shows(a, "Sort them")

    # An order moves too, without a text field.
    rowsOf = "[...document.querySelectorAll('#lesson .orderList li .text')].map(x => x.textContent).join()"
    begin = b.evaluate(rowsOf)
    for _ in range(3):
        a.locator("#lesson .orderList li", has_text="one").get_by_role("button", name="Move up").click()
    # It may have been on top from the start. This one always moves.
    a.locator("#lesson .orderList li >> nth=3").get_by_role("button", name="Move up").click()
    b.wait_for_function(f"(want) => {rowsOf} === want", arg=a.evaluate(rowsOf))
    assert a.evaluate(rowsOf).startswith("one")

    # Whoever is in the middle of something that the other device does not know is asked first.
    b.evaluate("mute = true")
    b.locator("#lesson .orderList li >> nth=2").get_by_role("button", name="Move up").click()
    # The order from the start would count as untouched, so it is not that one.
    if b.evaluate(rowsOf) == begin:
        b.locator("#lesson .orderList li >> nth=1").get_by_role("button", name="Move up").click()
    a.click("#unsure")
    press(a)
    b.wait_for_selector(".elsewhere:has-text('further on another device')")
    assert "Sort them" in now(b)
    assert b.evaluate("document.documentElement.scrollWidth <= innerWidth")
    b.evaluate("mute = false")
    b.click(".elsewhere button")
    shows(b, "The last thought")
    assert b.locator(".elsewhere").count() == 0
    # What was missed comes again on both.
    press(b)
    shows(a, "Sort them")
    a.click("#unsure")
    press(a)
    shows(b, "Sort them")
    b.click("#unsure")
    press(b)
    shows(a, "Say it yourself")
    a.locator("#lesson .answerBox textarea").press_sequentially("All of", delay=10)
    b.wait_for_function("document.querySelector('#lesson .answerBox textarea').value === 'All of'")
    b.locator("#lesson .answerBox textarea").press_sequentially(" it", delay=10)
    press(b)
    b.click(".grades button:has-text('Easy')")
    b.wait_for_selector("#lesson .finish")
    event = b.evaluate("Courses.get('both').evidence.one.at(-1)")
    # Three questions, two at the first try, although they were answered on two devices.
    assert (event["n"], event["k"]) == (3, 2), event
    print("One lesson on two devices passed")

    # The other one leaves the lesson when the course says that it is done.
    a.wait_for_function("App.view() === 'course'")
    a.wait_for_selector("text=You finished this lesson on another device")

    # Both without a connection, in the same lesson. Nothing is lost.
    for p in (a, b):
        go(p, "two")
        shows(p, "The first thought")
    for p in (a, b):
        p.evaluate("off = true")
        press(p)
    a.click("#lesson .option:has-text('good')")
    press(a)
    a.fill(GAP, "fore")
    b.click("#lesson .option:has-text('good')")
    press(b)
    b.fill(GAP, "for")
    # The draft is on the device after a restart.
    a.wait_for_timeout(1200)
    a.reload()
    a.wait_for_selector("#today button")
    go(a, "two")
    shows(a, "Two and two")
    assert a.input_value(GAP) == "fore"
    b.wait_for_timeout(1200)
    b.evaluate("off = false")
    b.evaluate("dispatchEvent(new Event('online')); document.dispatchEvent(new Event('visibilitychange'))")
    a.evaluate("dispatchEvent(new Event('online')); document.dispatchEvent(new Event('visibilitychange'))")
    a.wait_for_selector(".elsewhere:has-text('wrote something else')")
    assert a.input_value(GAP) == "fore"
    a.click(".elsewhere button")
    assert a.input_value(GAP) == "for"
    print("Two devices without a connection passed")

    # A restart in the middle keeps the answers, also for the grade.
    a.evaluate("off = false")
    b.evaluate("App.go('today')")
    go(a, "three")
    press(a)
    a.click("#lesson .option:has-text('good')")
    a.reload()
    a.wait_for_selector("#today button")
    go(a, "three")
    a.wait_for_selector("#lesson .feedback.right")
    press(a)
    for _ in range(3):
        a.fill(GAP, "nine")
        press(a)
    press(a)
    a.reload()
    a.wait_for_selector("#today button")
    go(a, "three")
    shows(a, "Sort them")
    a.click("#unsure")
    press(a)
    press(a)
    for again in range(4):
        a.click("#unsure")
        press(a)
    a.fill("#lesson .answerBox textarea", "All")
    press(a)
    a.click(".grades button:has-text('Easy')")
    a.wait_for_selector("#lesson .finish")
    event = a.evaluate("Courses.get('both').evidence.three.at(-1)")
    assert (event["n"], event["k"]) == (3, 1), event
    assert "nine" not in a.evaluate("JSON.stringify(Courses.get('both').memory.three)")
    # Once more starts empty, and stays on this device.
    before = len(rows)
    go(a, "three", redo=True)
    shows(a, "The first thought")
    press(a)
    assert a.locator("#lesson .option:enabled").count() == 3
    a.click("#lesson .option:has-text('good')")
    a.wait_for_timeout(200)
    assert len(rows) == before
    print("The grade after a restart passed")

    # Starting over begins a new round, and an old bookmark still counts.
    go(a, "four")
    press(a)
    a.click("#lesson .option:has-text('good')")
    press(a)
    go(a, "four", fresh=True)
    shows(a, "The first thought")
    press(a)
    assert a.locator("#lesson .option:enabled").count() == 3
    go(b, "four")
    shows(b, "Pick the good one")
    assert b.locator("#lesson .option:enabled").count() == 3
    c = device(390)
    c.wait_for_function("Courses.get('both')")
    c.evaluate("Courses.add({...Courses.get('both'), id: 'old', name: 'Old', done: []})")
    c.evaluate("localStorage['lemmahop-place:' + Progress.scope() + ':old:one'] = JSON.stringify({at: 5, more: [[5, 1, 1]]})")
    c.evaluate("App.go('lesson', {course: 'old', lesson: 'one'})")
    shows(c, "Pick the good one")
    assert "One more look" in c.inner_text("#lesson")
    assert not c.evaluate("Object.keys(localStorage).some(k => k.startsWith('lemmahop-place:'))")
    print("A new round and an old bookmark passed")

    # The records are in another space now, because two devices had made one each. What is
    # missing there is sent again, and what is newer there stays.
    go(a, "two")
    shows(a, "Two and two")
    a.evaluate("App.go('today')")
    old = dict(rows)
    lesson = a.evaluate("Object.entries(localStorage).filter(([k]) => k.startsWith('lemmahop-lesson:') && k.endsWith(':both:two'))[0][1]")
    kept = json.loads(lesson)
    assert kept["home"] == "private" and not kept["open"], kept
    first = next(i for i in old if i.endswith("." + next(iter(kept["rows"]))))
    newer = json.dumps({**json.loads(old[first][1]), "newer": 1})
    with bell:
        home[0] = "other"
        rows.clear()
        rows[first] = (old[first][0], newer)
    go(a, "two")
    a.wait_for_function("""(n) => { const k = JSON.parse(Object.entries(localStorage).find(([k]) => k.startsWith('lemmahop-lesson:') && k.endsWith(':both:two'))[1]);
      return k.home === 'other' && !k.open.length && Object.keys(k.rows).length >= n }""", arg=len(kept["rows"]))
    assert rows[first][1] == newer
    assert len(rows) >= len(kept["rows"]), rows
    print("Another space for the records passed")
    # A rating that is corrected in the middle of a lesson counts on the other device too.
    a.evaluate("(s) => Courses.update('both', (c) => ({...c, areas: [{...c.areas[0], lessons: [...c.areas[0].lessons, {id:'five', name:'Five', can:'Know it', steps:[s[5], s[1], s[0]]}]}]}))", STEPS)
    b.wait_for_function("Courses.get('both').areas[0].lessons.length === 5")
    go(a, "five")
    a.fill("#lesson .answerBox textarea", "All of it")
    press(a)
    a.click(".grades button:has-text('Easy')")
    shows(a, "Pick the good one")
    a.click(".grades button:has-text('Shaky')")
    a.wait_for_function("Object.entries(localStorage).some(([k, v]) => k.endsWith(':both:five') && v.includes('\\\\\"grade\\\\\":2') && !JSON.parse(v).open.length)")
    a.evaluate("App.go('today')")
    go(b, "five")
    shows(b, "Pick the good one")
    b.click("#lesson .option:has-text('good')")
    press(b)
    press(b)
    b.wait_for_selector("#lesson .finish")
    due = b.evaluate("Courses.get('both').memory.five")
    easy = b.evaluate("(() => { const c = Courses.get('both'); return Memory.rate({...c, memory: {}}, 'five', 4).memory.five })()") if b.evaluate("typeof Memory !== 'undefined'") else None
    assert not easy or due["due"] < easy["due"], (due, easy)
    print("A corrected rating passed")
    for p in (a, b, c):
        assert not p.errors, p.errors
    browser.close()
