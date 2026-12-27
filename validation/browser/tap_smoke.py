"""Everything on a board can be reached with a finger, also when it lies close together, and Pip has a tool repaired from the chat."""
import english
import json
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
SETUP = """(()=>{
  if(window.origin==='null')return;
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  window.calls=[];window.reply=()=>'';
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='tutor'){calls.push(data.request);const value=await reply(data.request);
      return typeof value==='string'?{answer:value,data:null,usage:{input:1,output:1}}:{answer:JSON.stringify(value),data:value,usage:{input:1,output:1}}}
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    return null}}};
})()"""
# A chip whose connections stand on its border, and a switch one cell beside the middle one.
CODE = """tool({
  start: (setup) => ({ parts: setup.parts, wires: setup.wires }),
  show(root, { state, change, locked }) {
    root.append(kit.board({ size: [16, 12], state, change, locked, kinds: {
      chip: { name: 'Chip', size: [5, 6], ports: [[0, 1], [0, 3], [0, 5]], turns: false, draw: () => kit.svg('rect', { x: 10, y: 2, width: 88, height: 116, rx: 6, fill: 'var(--paper)' }) },
      switch: { name: 'Switch', mark: 'S', size: [4, 2], ports: [[0, 1], [4, 1]], draw: () => kit.svg('path', { d: 'M0 20H80' }) },
    } }));
  },
  judge: (state, goal) => [{ ok: state.wires.length === goal.wires, text: state.wires.length + ' wires.' }],
  describe: (state) => state.wires.map((w) => w.from + ' to ' + w.to).join(', ') || 'No wires.',
});"""
PARTS = [{"id": "U1", "kind": "chip", "x": 9, "y": 2, "fixed": True}, {"id": "S1", "kind": "switch", "x": 4, "y": 4}]
WIRES = [{"from": "U1.0", "to": "U1.1"}, {"from": "S1.1", "to": "U1.1"}, {"from": "S1.0", "to": "U1.2"}]
SAMPLE = {"setup": {"parts": PARTS, "wires": WIRES}, "goal": {"wires": 0}, "solved": {"parts": PARTS, "wires": []}, "wrong": [{"parts": PARTS, "wires": WIRES}]}
COURSE = """([code, sample]) => { const c = structuredClone(Courses.bundled('chance')), t = c.areas[0].lessons[0], { wrong, ...task } = sample;
  window.CODE = code;
  const tools = [{ id: 'board', name: 'Circuit', about: '', code, guide: 'A board.', samples: [sample, sample], time: 1 }];
  Courses.add({ id: 'x', name: 'X', pages: [], done: [], tools, areas: [{ ...c.areas[0], lessons: [{ ...t, id: 'x1', name: 'Wires', cards: [],
    steps: [{ type: 'check', kind: 'tool', tool: 'board', prompt: 'Remove all wires.', ...task, shows: 'No wires.', why: 'So.', hint: 'Tap one.' }, { type: 'text', text: 'Done.' }] }] }] });
  App.go('lesson', { course: 'x', lesson: 'x1', fresh: true }) }"""

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    for width, touch in ((1100, False), (820, True), (360, True)):
        p = browser.new_context(reduced_motion="reduce", viewport={"width": width, "height": 1000}, has_touch=touch).new_page()
        p.set_default_timeout(30000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.add_init_script(SETUP)
        p.goto(f"http://127.0.0.1:{server.server_port}/")
        p.wait_for_function("!!window.Toolsmith")
        p.evaluate(COURSE, [CODE, SAMPLE])

        def board():
            p.wait_for_function("document.querySelector('.toolTask iframe') && !document.querySelector('.tool.starting')")
            f = p.locator(".toolTask iframe").content_frame
            f.locator("svg.board").wait_for()
            return f

        f = board()

        def tap(x, y, dx=0, dy=0):
            """A place on the board in cells, and so many pixels beside it."""
            f.locator("svg.board").scroll_into_view_if_needed()
            b = f.locator("svg.board").bounding_box()
            s = b["width"] / 340
            at = (b["x"] + (x * 20 + 10) * s + dx, b["y"] + (y * 20 + 10) * s + dy)
            (p.touchscreen.tap if touch else p.mouse.click)(*at)

        wires = lambda: f.locator(".line").count()
        chosen = lambda: f.locator(".chosen").evaluate_all("(all) => all.map((x) => x.dataset.key)")
        assert wires() == 3

        # --- the wire that runs along the border of the chip
        tap(9, 4, 2)
        assert chosen() == ["wire:0"], (width, chosen())
        # Another tap takes the chip below it, and one more takes nothing.
        tap(9, 4, 2)
        assert chosen() == ["U1"], (width, chosen())
        tap(9, 4, 2)
        assert chosen() == [], (width, chosen())
        # The middle of the chip is only the chip.
        tap(12, 5)
        assert chosen() == ["U1"], (width, chosen())
        tap(12, 5)
        tap(9, 4, 2)
        f.get_by_role("button", name="Remove", exact=True).click()
        assert wires() == 2, width

        # --- one that is only a cell long, between two connections
        tap(8.5, 5)
        assert chosen() == ["wire:0"], (width, chosen())
        p.keyboard.press("Delete")
        assert wires() == 1 and f.locator(".part").count() == 2, width
        # Both of its ends can still be reached, and a finger may be a little off.
        for x, dx, key in ((8, -3, "S1.1"), (9, 3, "U1.1")):
            tap(x, 5, dx)
            assert chosen() == [key], (width, key, chosen())
            tap(14, 0.5)
            assert chosen() == [], (width, chosen())

        # --- a connection names its wires, so none is ever out of reach
        tap(4, 5)
        f.get_by_role("button", name="Remove the wire to Chip U1, connection 3").click()
        assert wires() == 0, width

        # --- two taps draw one, and pulling a part leaves room between the connections
        tap(8, 5)
        tap(9, 5)
        assert wires() == 1, width
        if not touch:
            b = f.locator("svg.board").bounding_box()
            s = b["width"] / 340
            place = lambda x, y: (b["x"] + (x * 20 + 10) * s, b["y"] + (y * 20 + 10) * s)
            p.mouse.move(*place(6, 5.4))
            p.mouse.down()
            p.mouse.move(*place(5, 5.4), steps=3)
            p.mouse.move(*place(6.9, 5.4), steps=4)
            p.mouse.up()
            x = f.locator("[data-key='S1']").get_attribute("transform")
            assert "translate(100 80)" not in x and wires() == 1, x
            gap = f.locator(".port").evaluate_all("""(all) => { const at = all.map((g) => [g.dataset.key, ...g.getAttribute('transform').match(/[\\d.]+/g).map(Number)]);
              return Math.min(...at.flatMap((a) => at.filter((b) => a[0].split('.')[0] !== b[0].split('.')[0]).map((b) => Math.hypot(a[1] - b[1], a[2] - b[2])))) }""")
            assert gap >= 40, gap
        assert not errors, errors
        if width == 1100:
            p.wait_for_function("Player.context().work.what_is_there === 'S1.1 to U1.1'")
            # --- Pip offers a repair when the tool is in the way, and only then
            p.evaluate("reply = () => 'Tap the wire first.'")
            p.evaluate("Pip.open()")
            ask = lambda text: (p.fill("#askForm textarea", text), p.press("#askForm textarea", "Enter"))
            ask("How do I remove a wire?")
            p.wait_for_selector("#talk >> text=Tap the wire first.")
            assert not p.locator("#talk .notice").count()
            asked = p.evaluate("calls.at(-1)")
            assert '"interactive_element":"Circuit"' in asked["prompt"] and "[[tool]]" in asked["system"]
            edit = "~~~edit\n<<<<<<< before\n  describe: (state) =>\n=======\n  // repaired\n  describe: (state) =>\n>>>>>>> after\n~~~"
            p.evaluate("""(edit) => { reply = (r) => r.system.startsWith('You are Pip') ? 'The wire cannot be reached. [[tool]]' : r.system.startsWith('You repair') ? new Promise((done) => (window.send = () => done(edit))) : { problems: [] } }""", edit)
            ask("I cannot remove the wire at the chip")
            p.wait_for_selector("#talk .notice >> text=Shall Pip repair “Circuit”?")
            assert "[[tool]]" not in p.inner_text("#talk")
            p.click("#talk .notice >> text=Repair it")
            p.wait_for_selector("#talk .notice >> text=Pip is repairing it.")
            p.wait_for_function("!!window.send")
            wish = p.evaluate("calls.at(-1).prompt")
            assert "I cannot remove the wire at the chip" in wish and "Remove all wires." in wish and "S1.1 to U1.1" in wish, wish[-900:]
            p.evaluate("send()")
            p.wait_for_selector("#talk .notice >> text=It is repaired.")
            assert "// repaired" in p.evaluate("Courses.get('x').tools[0].code")
            # The open task has the new one, with what was built.
            f = board()
            f.locator(".line").wait_for(state="attached")
            assert wires() == 1
            # It did not work: said so, and it can be tried again. The old tool stays.
            p.evaluate("void (reply = (r) => { if (r.system.startsWith('You are Pip')) return 'I see. [[tool]]'; throw { code: 'limit', message: 'x' } })")
            ask("Still wrong")
            p.click("#talk .notice >> text=Repair it")
            p.wait_for_selector("#talk .notice >> text=Try again")
            assert "// repaired" in p.evaluate("Courses.get('x').tools[0].code")
            assert not errors, errors
    browser.close()
server.shutdown()
print("tap smoke passed")
