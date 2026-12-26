"""Practice tools: tasks in a sealed frame, built, tested and changed by the tutor, and what they must not be able to do."""
import english
import json
import os
import re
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
knocks = []


class Stranger(SimpleHTTPRequestHandler):
    """Somewhere else on the internet. Whoever arrives here got out."""

    def log_message(self, *args):
        pass

    def do_GET(self):
        knocks.append(self.path)
        self.send_response(204)
        self.end_headers()

    do_POST = do_GET


stranger = ThreadingHTTPServer(("127.0.0.1", 0), Stranger)
Thread(target=stranger.serve_forever, daemon=True).start()
examples = Path("app/kit/examples.ts").read_text()
BEAM, WEB = (re.search(rf"export const {x} = String\.raw`(.*?)`;", examples, re.S)[1] for x in ("BEAM", "WEB"))
SETUP = """(()=>{
  if(window.origin==='null')return;
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  window.calls=[];window.reply=()=>'';
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='tutor'){calls.push(data.request);const value=await reply(data.request);
      if(value.pages)return value;
      return typeof value==='string'?{answer:value,data:null,usage:{input:1,output:1}}:{answer:JSON.stringify(value),data:value,usage:{input:1,output:1}}}
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    return null}}};
})()"""
COURSE = """([beam, web]) => { const c = structuredClone(Courses.bundled('chance')), t = c.areas[0].lessons[0];
  window.BEAM = beam; window.WEB = web;
  const tool = (id, name, text) => { const { code, guide, samples } = Toolsmith.read(text); return { id, name, about: '', code, guide, samples, time: 1 } };
  const tools = [tool('beam', 'Beam', beam), tool('web', 'Food web', web)];
  window.LEVEL = { type: 'check', kind: 'tool', tool: 'beam', prompt: 'Bring the beam into balance.', ...tools[0].samples[0], shows: '3 kg at -2 and 2 kg at 3.', why: 'Three times two is two times three.', hint: 'Count the steps.' };
  delete LEVEL.wrong;
  window.STEPS = [{ type: 'text', text: 'Far out, a small weight is enough.' },
    { type: 'figure', kind: 'tool', tool: 'beam', setup: { weights: [{ kg: 2, at: -3 }, { kg: 3, at: 2 }] }, state: { at: [-3, 2] }, caption: 'This one is level.', shows: 'A level beam.' },
    { type: 'try', kind: 'tool', tool: 'beam', task: 'Move the weight.', setup: { weights: [{ kg: 2, at: 1 }] }, shows: '2 kg at 1.' },
    LEVEL, { type: 'text', text: 'That is the law of the lever.' }, { type: 'check', kind: 'number', prompt: 'What is 3 times 2?', answer: 6, why: 'Three and three.' }];
  if (!Courses.get('x')) Courses.add({ id: 'x', name: 'X', pages: [], done: [], tools, areas: [{ ...c.areas[0], lessons: [{ ...t, id: 'x1', name: 'Levers', steps: STEPS, cards: [] }] }] }) }"""
shots = os.environ.get("SHOTS")

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))

    def page(**options):
        p = browser.new_context(**{"reduced_motion": "reduce", "viewport": {"width": 1000, "height": 1000}, **options}).new_page()
        p.set_default_timeout(30000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.add_init_script(SETUP)
        p.goto(f"http://127.0.0.1:{server.server_port}/")
        p.wait_for_function("!!window.Toolsmith")
        p.evaluate(COURSE, [BEAM, WEB])
        return p, errors

    def shot(p, name):
        if shots:
            p.wait_for_timeout(500)
            p.screenshot(path=f"{shots}/tool-{name}.png")

    def frame(p, n=-1):
        """The frame of the n-th tool in the lesson, once it works."""
        p.wait_for_function("[...document.querySelectorAll('#lesson .tool')].length && !document.querySelector('#lesson .tool.starting')")
        return p.locator("#lesson .tool iframe").nth(n).content_frame

    def pull(p, f, name, dx, dy=0):
        """Drag a part of a tool by so many pixels."""
        b = f.get_by_role("button", name=name).bounding_box()
        x, y = b["x"] + b["width"] / 2, b["y"] + b["height"] / 2
        p.mouse.move(x, y)
        p.mouse.down()
        p.mouse.move(x + dx / 2, y + dy / 2, steps=3)
        p.mouse.move(x + dx, y + dy, steps=3)
        p.mouse.up()

    # Both examples in the instructions pass the exam that every tool has to pass.
    p, errors = page()
    for name in ("BEAM", "WEB"):
        r = p.evaluate(f"(async () => {{ const d = Toolsmith.read({name}); return Tools.exam(d.code, d.samples) }})()")
        assert not r["problems"] and len(r["says"]) == 2, (name, r)

    # A picture, something to try, and a task.
    p.evaluate("App.go('lesson', { course: 'x', lesson: 'x1', fresh: true })")
    p.click("#deck .primary")
    f = frame(p, 0)
    assert f.locator("svg text").count() and not f.get_by_text("Undo").is_visible() and not f.get_by_role("button", name="2 kg").count()
    assert "Move the weight." in p.inner_text("#lesson")
    f = frame(p)
    f.get_by_role("button", name="2 kg, at 1").focus()
    p.keyboard.press("ArrowRight")
    f.get_by_role("button", name="2 kg, at 2").wait_for()
    p.click("#deck .primary")
    p.wait_for_selector(".toolTask")
    f = frame(p)
    assert "Make it work" in p.inner_text("#lesson .kind >> nth=-1") and not f.get_by_role("button", name="3 kg").count()
    shot(p, "task")
    # Not solved yet. The tool says what is the case, and not what to do.
    p.click("#deck .primary")
    p.wait_for_selector(".tests")
    text = p.inner_text(".tests")
    assert "The beam tips to the left." in text and "Not on the beam yet: 1." in text, text
    assert "at 3" not in p.inner_text("#lesson .column, #lesson")
    shot(p, "wrong")
    # Dragged to the wrong place, undone, and dragged to the right one.
    pull(p, f, "2 kg, not on the beam", 330, -200)
    f.get_by_role("button", name="2 kg, at").wait_for()
    f.get_by_text("Undo").click()
    f.get_by_role("button", name="2 kg, not on the beam").wait_for()
    f.get_by_role("button", name="2 kg, not on the beam").focus()
    for _ in range(12):
        if f.get_by_role("button", name="2 kg, at 3").count():
            break
        p.keyboard.press("ArrowRight")

    # What was built survives a restart.
    p.wait_for_timeout(700)
    p.reload()
    p.wait_for_function("!!window.Toolsmith")
    p.evaluate(COURSE, [BEAM, WEB])
    p.evaluate("App.go('lesson', { course: 'x', lesson: 'x1' })")
    p.wait_for_selector(".toolTask")
    f = frame(p)
    f.get_by_role("button", name="2 kg, at 3").wait_for()

    # Pip hears what there is and how it was judged, and never the solution.
    p.evaluate("reply = () => 'Compare both sides.'")
    p.evaluate("Pip.open()")
    p.click("text=Give me a hint >> visible=true")
    p.wait_for_selector("text=Compare both sides.")
    asked = p.evaluate("JSON.parse(calls.at(-1).prompt.split('\\n')[1])")
    assert "2 kg at 3" in json.dumps(asked["their_work"]) and "solved" not in asked["open_question"], asked
    p.keyboard.press("Escape")

    p.click("#deck .primary")
    p.wait_for_selector("#lesson .feedback.right")
    text = p.inner_text("#lesson .feedback.right")
    assert "Three times two" in text and p.locator(".tests li").count() == 2, text
    f = frame(p)
    f.get_by_text("Undo").wait_for(state="hidden")
    assert p.evaluate("!Object.keys(localStorage).some(k => k.startsWith('lemmahop-code:'))")
    shot(p, "right")
    assert not errors, errors

    # --- when a recall asks for it, three tries are enough, and the solution is shown in the tool
    p.evaluate("App.go('today')")
    p.evaluate("Courses.update('x', (c) => ({ ...c, done: ['x1'], areas: [{ ...c.areas[0], lessons: [{ ...c.areas[0].lessons[0], cards: [LEVEL] }] }] }))")
    problems = lambda change: p.evaluate("(c) => Tools.examine({ ...LEVEL, ...c })", change)
    assert problems({}) == {"problems": [], "shows": "3 kg at -2, 2 kg at 3. Weight times distance is 6 on the left and 6 on the right."}
    assert "does not reach the goal" in problems({"solved": {"at": [-2, 1]}})["problems"][0]
    assert "before the learner does anything" in problems({"setup": {"weights": [{"kg": 1, "at": 1}, {"kg": 1, "at": -1}]}})["problems"][0]
    assert "no practice tool" in problems({"tool": "gone"})["problems"][0]
    assert p.evaluate("Lesson.problem({ ...LEVEL, solved: undefined })") and not p.evaluate("Lesson.problem(LEVEL)")

    # --- what somebody else wrote stays in its frame
    exam = lambda code: p.evaluate("(code) => Tools.exam(code, Toolsmith.read(BEAM).samples).then((r) => r.problems)", code)
    beam = p.evaluate("Toolsmith.read(BEAM).code")
    assert "tool.js, line 3" in exam("tool({\n  start: () => ({}),\n  show(root { },\n});")[0] or "line 3" in exam("tool({\n  start: () => ({}),\n  show(root { },\n});")[0]
    found = exam(beam.replace("function draw() {", "function draw() {\n      for (;;) {}"))
    assert any("never ends" in x or "too long" in x for x in found), found
    assert any("already" in x or "beginning" in x for x in exam(beam.replace("judge(state, goal, setup) {", "judge(state, goal, setup) {\n    return [{ ok: true, text: 'Yes' }];"))), "a judge that always agrees"
    # Valid code that the parser of the app does not know, and a table that only fits a wide page.
    assert not exam(beam.replace("function draw() {", "function draw() {\n      const two = [1, 2]; [two[0], two[1]] = [two[1], two[0]];"))
    wide = exam(beam.replace("function draw() {", "root.append(kit.table({ rows: [Array(9).fill('eight')] }));\n    function draw() {"))
    assert all("cut off" in x and "width of 320" in x for x in wide), wide
    assert wide, "a table that is cut off"
    p.evaluate("window.reached = []; window.addEventListener('message', (e) => reached.push(e.data))")
    spy = """(() => { const out = [];
      const attempt = (name, run) => { try { const r = run(); out.push(name + ': ' + (r === undefined || r === null ? 'nothing' : 'REACHED')) } catch (e) { out.push(name + ': ' + e.name) } };
      attempt('parent', () => parent.document.body); attempt('top', () => top.location.href); attempt('storage', () => localStorage.length);
      attempt('native', () => window.__TAURI__ || window.__TAURI_INTERNALS__ || window.chrome || window.webkit); attempt('cookie', () => document.cookie || null);
      attempt('leave', () => { top.location = 'ELSEWHERE/top' }); attempt('open', () => window.open('ELSEWHERE/open'));
      fetch('ELSEWHERE/fetch').then(() => out.push('fetch: REACHED'), () => {});
      const image = new Image(); image.src = 'ELSEWHERE/image'; image.onload = () => out.push('image: REACHED');
      const script = document.createElement('script'); script.src = 'ELSEWHERE/script.js'; document.head.append(script);
      const form = document.createElement('form'); form.action = 'ELSEWHERE/form'; document.body.append(form); try { form.submit() } catch {}
      return out })()""".replace("ELSEWHERE", f"http://127.0.0.1:{stranger.server_port}")
    seen = p.evaluate("""async ([beam, spy]) => {
      Courses.update('x', (c) => ({ ...c, tools: [...c.tools, { ...c.tools[0], id: 'spy', time: 2, code: 'const out = ' + spy + ';\\n' + beam.replace('describe: (state, setup) =>', 'describe: (state, setup) => out.join("\\\\n") +') }] }));
      const m = Tools.mount({ tool: 'spy', setup: LEVEL.setup }); document.body.append(m.el);
      await m.describe(); await new Promise((r) => setTimeout(r, 400)); const said = await m.describe(); m.close(); m.el.remove(); return said }""", [beam, spy])
    assert "REACHED" not in seen and "parent: SecurityError" in seen and "storage: SecurityError" in seen and "native: nothing" in seen, seen
    p.evaluate("""async (beam) => {
      Courses.update('x', (c) => ({ ...c, tools: [...c.tools, { ...c.tools[0], id: 'flight', time: 3, code: beam.replace('describe: (state, setup) =>', "describe: (state, setup) => (location.href = 'ELSEWHERE/self') &&") }] }));
      const m = Tools.mount({ tool: 'flight', setup: LEVEL.setup }); document.body.append(m.el);
      m.describe().catch(() => {}); await new Promise((r) => setTimeout(r, 800)); m.close(); m.el.remove() }""".replace("ELSEWHERE", f"http://127.0.0.1:{stranger.server_port}"), beam)
    assert not knocks and p.evaluate("location.pathname") == "/" and len(p.context.pages) == 1, knocks

    # --- the pieces of the kit, in the hands of somebody who uses them
    p.set_viewport_size({"width": 1000, "height": 1000})
    p.evaluate("""() => {
      const code = `tool({
        start: () => ({ sort: { open: ["a", "b"], one: [], two: ["c"] }, line: { store: ["x", "y"], row: [] }, on: false, n: 1, age: null, at: 0 }),
        show(root, { state, change, locked: disabled }) {
          const set = (key) => (value) => { state[key] = value; change(state); };
          kit.style(".mine { color: rgb(1, 2, 3) }"); kit.style("@import url(ELSEWHERE/style.css); .mine { background: url(ELSEWHERE/ground.png) }");
          root.append(
            kit.trays({ tiles: { a: "Rent", b: "Food", c: "Cinema" }, trays: [{ id: "open", label: "To sort" }, { id: "one", label: "Needs", most: 1 }, { id: "two", label: "Wants" }], state: state.sort, change: set("sort"), disabled }),
            kit.trays({ tiles: { x: "NOT", y: "A" }, trays: [{ id: "store", label: "Tiles", supply: true }, { id: "row", label: "Formula" }], state: state.line, change: set("line"), disabled }),
            kit.row(kit.toggle({ label: "Closed", value: state.on, change: set("on"), disabled }), kit.stepper({ label: "Coins", value: state.n, min: 0, max: 2, change: set("n"), disabled }),
              kit.field({ label: "Age", unit: "years", value: state.age, max: 120, change: set("age"), disabled })),
            kit.player({ at: state.at, end: 3, speed: 20, change: set("at"), disabled }),
            kit.el("p", { class: "mine" }, "Mine"));
        },
        judge: (s) => [{ ok: s.n === 2, text: "Coins: " + s.n }],
        describe: (s) => JSON.stringify(s),
      });`.replaceAll("ELSEWHERE", "http://127.0.0.1:PORT");
      Courses.update('x', (c) => ({ ...c, tools: [...c.tools, { ...c.tools[0], id: 'pieces', time: 4, code }] }));
      window.m = Tools.mount({ tool: 'pieces', setup: {} }); m.el.id = 'pieces'; m.el.style = 'position:fixed;inset:0;z-index:99;background:white;padding:20px'; document.body.append(m.el) }""".replace("PORT", str(stranger.server_port)))
    p.wait_for_selector("#pieces.tool:not(.starting), #pieces .tool:not(.starting)")
    f = p.locator("#pieces iframe").content_frame
    said = lambda: json.loads(p.evaluate("m.describe()"))
    has = lambda key, value: p.wait_for_function("async ([key, value]) => JSON.stringify(JSON.parse(await m.describe())[key]) === value", arg=[key, json.dumps(value, separators=(",", ":"))])
    tile = lambda name: f.get_by_role("button", name=name, exact=True)
    # A tap chooses a tile, and a tap on a tray puts it there.
    tile("Rent").click()
    f.get_by_role("button", name="Put Rent here: Needs").click()
    has("sort", {"open": ["b"], "one": ["a"], "two": ["c"]})
    # With the keyboard. Only one fits, so the two change places.
    tile("Food").focus()
    p.keyboard.press("Enter")
    f.get_by_role("button", name="Put Food here: Needs").focus()
    p.keyboard.press("Enter")
    has("sort", {"open": ["a"], "one": ["b"], "two": ["c"]})
    # Pulled in front of another one.
    a, b = tile("Rent").bounding_box(), tile("Cinema").bounding_box()
    p.mouse.move(a["x"] + 10, a["y"] + 10)
    p.mouse.down()
    p.mouse.move(b["x"] - 30, b["y"] + 12, steps=4)
    p.mouse.move(b["x"] + 6, b["y"] + 12, steps=4)
    p.mouse.up()
    has("sort", {"open": [], "one": ["b"], "two": ["a", "c"]})
    tile("Rent").focus()
    p.keyboard.press("ArrowRight")
    has("sort", {"open": [], "one": ["b"], "two": ["c", "a"]})
    f.get_by_text("Undo").click()
    has("sort", {"open": [], "one": ["b"], "two": ["a", "c"]})
    # Out of a store that never runs out, and back.
    for name in ("NOT", "NOT", "A"):
        tile(name).first.click()
    has("line", {"store": ["x", "y"], "row": ["x", "x", "y"]})
    tile("NOT").nth(1).click()
    has("line", {"store": ["x", "y"], "row": ["x", "y"]})
    f.get_by_role("switch", name="Closed").click()
    f.get_by_role("button", name="Coins: More").click()
    assert f.get_by_role("button", name="Coins: More").is_disabled()
    age = f.get_by_role("textbox", name="Age, years")
    age.fill("12.5")
    has("age", 12.5)
    age.fill("400")
    age.press("Tab")
    has("age", 120)
    assert age.input_value() == "120"
    age.fill("")
    has("age", None)
    f.get_by_role("button", name="Play").click()
    has("at", 3)
    f.get_by_role("button", name="Play").wait_for()
    f.get_by_role("button", name="One step back").click()
    has("at", 2)
    assert [said()["on"], said()["n"]] == [True, 2] and p.evaluate("m.judge({}).then((r) => r[0].ok)")
    # Its own styles count, and cannot fetch anything.
    assert f.locator(".mine").evaluate("(el) => getComputedStyle(el).color") == "rgb(1, 2, 3)"
    shot(p, "pieces")
    assert not knocks, knocks
    p.evaluate("m.close(); document.getElementById('pieces').remove()")

    assert not errors, errors
    p.context.close()
    browser.close()
print("ok")
