"""Pictures for a course: searched, chosen, drawn, shown in lessons and tools, credited and removed."""
import core
import english
import json
import os
import re
import shutil
import struct
import zlib
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import parse_qs, unquote, urlparse
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()


def png(w, h, rgb):
    part = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    return b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + part(b"IDAT", zlib.compress((b"\0" + bytes(rgb) * w) * h)) + part(b"IEND", b"")


# A service like Wikimedia Commons, which has too much to do at first.
SYMBOL = """<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="100mm" height="100mm" onload="parent.bad=1">
<style>.l{stroke:#000;fill:none} @import url(https://evil.example/x.css);</style><script>parent.bad=1</script><rect width="378" height="378" fill="#ffffff"/>
<a xlink:href="https://evil.example/"><path class="l" d="M10 40H60M60 10V70" onclick="parent.bad=1" style="stroke-width:4"/></a><path style="stroke:rgb(0,0,0);fill:url(https://evil.example/f)" d="M80 10V70M80 40H130"/><text x="60" y="95">C1</text></svg>"""


def entry(n, title, mime="image/jpeg", licence="CC BY-SA 4.0", by="<a href='//x'>Ada &amp; Co</a>"):
    host = "https://upload.wikimedia.org/"
    return {"index": n, "title": "File:" + title, "imageinfo": [{"size": 5000, "width": 800, "height": 400, "mime": mime, "url": host + "full/" + title, "thumburl": host + "small/" + title + ".png",
        "descriptionurl": "https://commons.wikimedia.org/wiki/File:" + title.replace(" ", "_"), "extmetadata": {"LicenseShortName": {"value": licence}, "LicenseUrl": {"value": "https://creativecommons.org/licenses/by-sa/4.0"},
        "Artist": {"value": by}, "ImageDescription": {"value": "<b>About</b> " + title}}}]}


FOUND = {
    "ceramic disc capacitor": [entry(2, "Disc.jpg"), entry(1, "Advert.jpg", licence="Fair use"), entry(3, "Many.jpg")],
    "capacitor symbol": [entry(1, "Capacitor.svg", "image/svg+xml", "CC BY 3.0")],
    "Zither": [entry(1, "Zither on a table.jpg")],
    "breadboard top": [entry(1, "Board.jpg", licence="Public domain", by="Unknown authorUnknown author")],
}
calls, busy = [], [1]


def commons(route):
    url = route.request.url
    calls.append(unquote(url).replace("+", " "))
    head = {"access-control-allow-origin": "*"}
    if "/w/api.php" in url:
        q = parse_qs(urlparse(url).query)
        if busy[0]:
            busy[0] -= 1
            return route.fulfill(json={"error": {"code": "cirrussearch-too-busy-error"}}, headers=head)
        if "titles" in q:
            title = q["titles"][0][5:].replace("_", " ")
            one = entry(1, title)
            one["imageinfo"][0]["thumburl"] = "https://upload.wikimedia.org/large/" + title + ".png"
            return route.fulfill(json={"query": {"pages": [one]}}, headers=head)
        words = re.sub(r" file\w+:\S+", "", q["gsrsearch"][0])
        return route.fulfill(json={"query": {"pages": FOUND.get(words, [])}} if words in FOUND else {"batchcomplete": True}, headers=head)
    if url.endswith(".svg"):
        return route.fulfill(body=SYMBOL, content_type="image/svg+xml", headers=head)
    route.fulfill(body=png(80, 40, (200, 120, 40)), content_type="image/png", headers=head)


TOOL = """tool({
  start: (setup) => ({ at: 0 }),
  show(root, { setup, state, change, locked }) {
    const mark = kit.svg("circle", { r: 12, cy: 90, fill: "var(--accent)" }), put = () => mark.setAttribute("cx", 60 + state.at * 60), picture = kit.svg("svg", { viewBox: "0 0 360 200" }, kit.image("BOARD", { x: 20, y: 10, width: 320 }), setup.symbol && kit.image(setup.symbol, { x: 300, y: 150, width: 40 }), mark);
    put();
    root.append(picture, kit.button("Next hole", () => { state = { at: (state.at + 1) % 5 }; put(); change(state); }, { disabled: locked }));
  },
  judge: (state, goal) => [{ ok: state.at === goal.at, text: "The leg is in hole " + (state.at + 1) + "." }],
  describe: (state) => "A breadboard. The leg is in hole " + (state.at + 1) + ".",
});"""
SAMPLES = json.dumps([{"setup": {}, "goal": {"at": n}, "solved": {"at": n}, "wrong": [{"at": 0}]} for n in (1, 2)])
SETUP = """(()=>{
  if(window.origin==='null')return;
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  localStorage.setItem('lemmahop-device','d');
  window.asked=[];window.picks=[];window.sketches=[];window.lessons=[];window.TOOL=""" + json.dumps(TOOL) + """;window.SAMPLES=""" + json.dumps(SAMPLES) + """;
  const json=(v)=>({answer:JSON.stringify(v),data:v,usage:{input:1,output:1}}), text=(s)=>({answer:s,data:null,usage:{input:1,output:1}});
  window.given=(r)=>JSON.parse(r.prompt.split('\\n').find(l=>l.startsWith('{')));
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    if(cmd!=='tutor')return null;
    const r=data.request,s=r.system;asked.push(r);""" + core.PICTURES + """
    if(s.startsWith('You write lessons'))return json(lessons.shift());
    if(s.startsWith('You make diagrams'))return json({pictures:sketches.shift()});
    if(s.startsWith('You choose pictures'))return json({pictures:picks.shift()});
    if(s.startsWith('A learner asks for pictures'))return json({pictures:[
      {name:'Capacitor',as:'symbol',search:'capacitor symbol',shows:'Two plates.'},{name:'Ground',as:'symbol',search:'ground symbol',shows:'Three lines.'}]});
    if(s.startsWith('You program')){
      const board=(given(r).pictures||[]).find(p=>p.name==='Breadboard');
      return text(board?'~~~js\\n'+TOOL.replace('BOARD',board.id)+'\\n~~~\\n~~~guide\\nat is the hole.\\n~~~\\n~~~samples\\n'+SAMPLES+'\\n~~~':'~~~pictures\\n[{"name":"Breadboard","as":"photo","search":"breadboard top","shows":"from above"}]\\n~~~')}
    if(s.startsWith('You test an interactive'))return json({problems:[]});
    if(s.startsWith('You test'))return json({errors:[],checks:given(r).steps.filter(x=>x.type==='check').map(x=>({step:x.step,answer:x.kind==='choice'?'A capacitor':'skip',doubt:''}))});
    throw {code:'failed',message:'Not today'}}}};
})()"""
COURSE = """() => {
  const row = (n) => ({ id: 't' + n, name: 'Idea ' + n, can: 'use idea ' + n, needs: [] }),
    first = { ...structuredClone(Courses.bundled('chance')).areas[0].lessons[0], ...row(1), concept: 'Idea 1', requires: [], cards: [],
      steps: [{ type: 'text', text: 'One.' }, { type: 'check', kind: 'explain', prompt: 'Why?', answer: 'Counting.', points: ['you count'] }] };
  Courses.add({ id: 'x', name: 'Secret hobby', pages: [], done: ['t1'], evidence: {}, areas: [{ source: 'p', name: 'P', biome: 'alpine', lessons: [first] }],
    plan: { device: 'd', write: 'paused', about: 'Electronics', paths: [{ id: 'p', name: 'P', biome: 'alpine', lessons: [row(1), row(2), row(3), row(4)] }] } });
  const what = (figure) => ({ type: 'check', kind: 'choice', prompt: 'What is this part?', options: [{ text: 'A capacitor' }, { text: 'A battery', why: 'It has no poles.' }], correct: 0, why: 'A disc with two legs.', figure }),
    why = { type: 'check', kind: 'explain', prompt: 'What does it do?', answer: 'It stores charge.', points: ['stores charge'] },
    text = (text) => ({ type: 'text', text });
  window.what = what;
  lessons.push({ concept: 'Capacitor', steps: [text('Your board has orange discs on it.'),
      { type: 'figure', kind: 'picture', name: 'Disc capacitor', as: 'photo', search: 'ceramic disc capacitor', shows: 'One capacitor.', caption: 'It has no plus and no minus.' },
      { type: 'figure', kind: 'picture', name: 'Unicorn', as: 'photo', search: 'unicorn', shows: 'A unicorn.' },
      text('It stores a little charge.'), what({ kind: 'picture', name: 'Disc capacitor' }), what({ kind: 'picture', name: 'Unicorn' }), text('The two legs can be swapped.'), why], cards: [what({ kind: 'picture', name: 'disc capacitor' })] });
}"""
shots = os.environ.get("SHOTS")

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    context = browser.new_context(reduced_motion="reduce", viewport={"width": 1100, "height": 1000})
    context.route(re.compile(r"^https://\w+\.wikimedia\.org/"), commons)
    strangers = []
    context.on("request", lambda r: strangers.append(r.url) if not re.match(r"(https://\w+\.wikimedia\.org/|http://127\.0\.0\.1|data:|blob:|about:)", r.url) else None)
    p = context.new_page()
    p.set_default_timeout(30000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.add_init_script(SETUP)
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    p.wait_for_function("!!window.Library")
    p.evaluate(COURSE)

    def shot(name):
        if shots:
            p.wait_for_timeout(500)
            p.screenshot(path=f"{shots}/library-{name}.png")

    # --- a lesson describes a picture. The search is busy once, a file that is not free is not offered.
    p.evaluate("picks.push([{ name: 'Disc capacitor', number: 1, shows: 'An orange disc with two legs.' }, { name: 'Unicorn', number: 0, shows: '' }]); void Writer.retry('x', 't2')")
    p.wait_for_function("Courses.lessons(Courses.get('x')).length === 2")
    chosen = p.evaluate("asked.find((r) => r.system.startsWith('You choose pictures'))")
    data = json.loads(next(x for x in chosen["prompt"].split("\n") if x.startswith("{")))
    assert [f["title"] for f in data["wanted"][0]["found"]] == ["Disc", "Many"] and data["wanted"][1]["found"] == [] and len(chosen["image"]) > 500, data
    lesson = p.evaluate("Courses.lessons(Courses.get('x'))[1]")
    kinds = [s.get("kind", "text") for s in lesson["steps"]]
    assert kinds == ["text", "picture", "text", "choice", "text", "explain"], kinds
    [disc] = p.evaluate("Courses.get('x').library")
    assert lesson["steps"][1] == {"type": "figure", "kind": "picture", "picture": disc["id"], "shows": "An orange disc with two legs.", "caption": "It has no plus and no minus."}, lesson["steps"][1]
    assert lesson["steps"][3]["figure"]["picture"] == lesson["cards"][0]["figure"]["picture"] == disc["id"]
    assert disc["file"].endswith("/large/Disc.jpg.png") and disc["by"] == "Ada & Co" and disc["ratio"] == 2 and "svg" not in disc, disc
    # Nothing about the learner or the course goes out.
    assert not [c for c in calls if "ecret" in c or "obby" in c] and any("ceramic disc capacitor filetype:bitmap" in c for c in calls), calls[:3]

    # In the lesson, with its author. Above a question it stands again only later.
    p.evaluate("App.go('lesson', { course: 'x', lesson: 't2' })")
    p.keyboard.press("Enter")
    p.wait_for_function("document.querySelector('.original.photo img')?.naturalWidth === 80")
    assert p.inner_text(".figure .from") == "Picture: Ada & Co · Wikimedia Commons · CC BY-SA 4.0", p.inner_text(".figure .from")
    assert p.get_attribute(".figure .from a >> nth=1", "href") == "https://creativecommons.org/licenses/by-sa/4.0"
    shot("lesson")
    for _ in range(2):
        p.keyboard.press("Enter")
    p.wait_for_selector("text=What is this part?")
    assert p.locator(".original.photo").count() == 2
    # A device without the photo gets it again, and says so if it cannot.
    away = re.compile(r"^https://upload\.wikimedia\.org/large/")
    context.route(away, lambda r: r.abort())
    q = context.new_page()
    q.add_init_script(SETUP)
    q.goto(f"http://127.0.0.1:{server.server_port}/")
    q.wait_for_function("!!window.Library")
    q.evaluate("(library) => { Courses.add({ id: 'y', name: 'Y', pages: [], done: [], library }); document.body.append(Blocks.render({ type: 'figure', kind: 'picture', picture: library[0].id, shows: library[0].shows })) }", [{**disc, "id": "disc-again", "file": disc["file"] + "?again"}])
    q.wait_for_selector("text=The picture itself appears when you are online.")
    assert "An orange disc with two legs." in q.inner_text(".original.gone")
    # A course from somebody else does not make the app call other places.
    assert q.evaluate("(p) => Library.packed([{ ...p, file: 'https://evil.example/pixel.png' }])", disc)[0]["data"] == ""
    q.close()
    context.unroute(away)

    # --- a diagram is drawn for the step. Pip looks at it once and corrects what is wrong.
    p.evaluate("""() => {
      const draw = (d) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 120"><path d="${d}" fill="none" stroke="#000" stroke-width="2"/><text x="20" y="40" font-size="14">3.3 V</text></svg>`,
        order = { type: 'figure', kind: 'picture', name: 'LED at a pin', as: 'diagram', shows: 'A pin, a resistor and an LED in a row.' };
      sketches.push([{ name: 'LED at a pin', svg: draw('M10 60H100'), shows: 'Something is missing.' }], [{ name: 'LED at a pin', svg: draw('M10 60H310'), shows: 'A pin at 3.3 V and a line to ground.' }]);
      lessons.push({ concept: 'Circuit', steps: [{ type: 'text', text: 'One.' }, order, { type: 'text', text: 'Two.' }, what(order), { type: 'text', text: 'Three.' },
        { type: 'check', kind: 'explain', prompt: 'Why?', answer: 'So.', points: ['so'] }], cards: [] });
      void Writer.retry('x', 't3');
    }""")
    p.wait_for_function("Courses.lessons(Courses.get('x')).length === 3")
    first, second = p.evaluate("asked.filter((r) => r.system.startsWith('You make diagrams')).map((r) => [r.prompt.includes('M10 60H100'), (r.image || '').length > 500])")
    assert first == [False, False] and second == [True, True], (first, second)
    drawn = p.evaluate("Courses.get('x').library.at(-1)")
    assert drawn["kind"] == "diagram" and "H310" in drawn["svg"] and drawn["shows"] == "A pin at 3.3 V and a line to ground." and drawn["plain"], drawn
    steps = p.evaluate("Courses.lessons(Courses.get('x'))[2].steps")
    assert steps[1]["picture"] == steps[3]["figure"]["picture"] == drawn["id"], steps
    # Whoever tests the lesson knows what came before.
    tested = p.evaluate("asked.findLast((r) => r.system.startsWith('You test a lesson')).prompt")
    assert "Idea 1: use idea 1" in tested and "Idea 2: use idea 2" in tested, tested[:600]
    p.evaluate("Library.remove('x', Courses.get('x').library.at(-1).id)")

    # --- asked for by hand: one symbol is found and cleaned, the other one is drawn
    p.evaluate("""picks.push([{ name: 'Capacitor', number: 1, shows: 'Two plates.' },
      { name: 'Ground', number: 0, shows: 'Three lines.', svg: '<svg viewBox="0 0 100 100"><path d="M50 0V40M20 40H80M32 56H68M44 72H56" stroke="black" stroke-width="3" fill="none"/></svg>'.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"') }]);
      App.go('course', { id: 'x' })""")
    p.click("#courseTabs >> text=Contents")
    p.click("text=Ask Pip for pictures")
    p.fill(".toolWish textarea", "The usual symbols")
    p.click("text=Let Pip look")
    p.wait_for_selector("text=2 pictures are in your course.")
    p.wait_for_function("document.querySelectorAll('.gallery img').length === 3 && [...document.querySelectorAll('.gallery img')].every((i) => i.naturalWidth)")
    _, plates, ground = p.evaluate("Courses.get('x').library")
    svg = plates["svg"]
    assert plates["plain"] and ground["plain"] and "currentColor" in svg and "page" not in ground, ground
    assert not re.search(r"script|evil|onload|onclick|<rect|<a |style=", svg), svg
    assert 1 < plates["ratio"] < 2 and "C1" in svg, plates["ratio"]
    dark = "Library.image(Courses.get('x').library[1]).src"
    before = p.evaluate(dark)
    p.evaluate("Theme.set('dusk')")
    p.wait_for_function("document.querySelector('.gallery [aria-label=Capacitor] img').src !== '" + before.replace("'", "\\'") + "'")
    shot("contents")
    p.click(".gallery [aria-label=Capacitor]")
    p.wait_for_selector(".toolDialog .original.symbol.plain img")
    assert "colours changed" in p.inner_text(".toolDialog .from"), p.inner_text(".toolDialog .from")
    shot("symbol")
    p.click(".toolDialog [aria-label=Close]")
    p.click(".gallery [aria-label=Ground]")
    assert "Drawn by Pip" in p.inner_text(".toolDialog .from")
    p.click("text=Remove this picture")
    p.wait_for_function("document.querySelectorAll('.gallery img').length === 2")

    # --- a tool that needs a photo first asks for it, and names its author
    p.evaluate("asked.length = 0; picks.push([{ name: 'Breadboard', number: 1, shows: 'Rows of holes.' }])")
    p.click("text=Ask Pip for a tool")
    p.fill(".toolWish textarea", "Put parts into a breadboard")
    p.click("text=Let Pip build it")
    p.wait_for_selector("text=” is ready.")
    said = p.evaluate("asked.map((r) => [r.system.split(' ').slice(0, 3).join(' '), !!r.image])")
    assert said == [["You program interactive", False], ["You choose pictures", True], ["You program interactive", True], ["You test an", True]], said
    board = p.evaluate("Courses.get('x').library.at(-1)")
    p.locator("#toasts").locator("text=Try it").click()
    p.wait_for_function("document.querySelector('.toolDialog .tool') && !document.querySelector('.tool.starting')")
    inside = p.locator(".toolDialog iframe").content_frame
    assert inside.locator(f"[data-picture='{board['id']}'] image").get_attribute("href").startswith("data:image/png")
    assert p.inner_text(".toolDialog .tool > .from") == "Wikimedia Commons · Public domain", p.inner_text(".toolDialog .tool > .from")
    shot("tool")
    # A task can name another one from the library. One that is gone leaves its name.
    tool = p.evaluate("Courses.get('x').tools[0].id")
    seen = p.evaluate("""async ([tool, symbol]) => { const use = (setup) => Tools.examine({ type: 'try', kind: 'tool', tool, setup });
      const code = Tools.get(tool).code, sample = { setup: { symbol: 'gone-123456' }, goal: { at: 1 }, solved: { at: 1 }, wrong: [{ at: 0 }] };
      return [(await use({ symbol })).problems, (await Tools.exam(code, [sample], Courses.get('x').library)).problems] }""", [tool, plates["id"]])
    assert seen[0] == [] and any("there is no picture “gone-123456”" in x for x in seen[1]), seen
    p.click(".toolDialog [aria-label=Close]")

    # --- without permission nothing goes out, and Pip can still draw
    p.locator(".toolSwitch", has_text="Wikimedia Commons").locator("input").uncheck()
    assert p.evaluate("Courses.get('x').plan.pictures") is False
    # Nothing holds all of the words. The name alone finds the thing.
    names = "Commons.search('Zither tuning pins', 'photo').then((found) => found.map((x) => x.title))"
    assert p.evaluate(names) == ["Zither on a table"]
    calls.clear()
    p.evaluate("picks.push([{ name: 'Ground', number: 3, shows: 'Three lines.', svg: '<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 9 9\"><path d=\"M1 1H8\" stroke=\"#000\"/></svg>' }]); asked.length = 0")
    found = p.evaluate("Library.find('x', Library.wants([{ name: 'Ground', as: 'symbol', search: 'ground', shows: '' }, { name: 'capacitor', as: 'symbol' }])).then((m) => [...m.keys()])")
    # The number was never on offer, so the drawing counts.
    assert sorted(found) == ["Ground", "capacitor"] and not calls and "image" not in p.evaluate("Object.keys(asked[0]).filter((k) => asked[0][k])"), [found, calls]
    offered = p.evaluate("lessons.push({ concept: 'No', steps: [] }); Writer.retry('x', 't3').catch(() => {}); new Promise((r) => setTimeout(() => r(asked.find((a) => a.system.startsWith('You write lessons')).prompt), 300))")
    assert disc["id"] in offered and '"pictures"' in offered and "currentColor" not in offered
    assert not strangers and p.evaluate("window.bad") is None, strangers
    assert not errors, errors
    browser.close()
print("Library passed")
