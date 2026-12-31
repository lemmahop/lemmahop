"""Things in a picture: found and checked while a lesson is written, a guided look with names to cover, and questions that are answered in the picture."""
import core
import english
import json
import re
import shutil
import struct
import zlib
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()


def png(w, h, rgb):
    part = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    return b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + part(b"IDAT", zlib.compress((b"\0" + bytes(rgb) * w) * h)) + part(b"IEND", b"")


# Where things are in the picture of this test, in percent, and where a name is printed.
PLACES = {
    "saddle": {"at": [30, 20], "outline": [[20, 15], [40, 15], [40, 25], [20, 25]], "label": [42, 15, 55, 20]},
    "front wheel": {"at": [80, 75], "outline": [[65, 60], [95, 60], [95, 90], [65, 90]]},
    "rear wheel": {"at": [20, 75], "outline": [[5, 60], [35, 60], [35, 90], [5, 90]]},
    "pedal": {"at": [50, 80], "outline": [[47, 77], [53, 77], [53, 83], [47, 83]]},
    # The point lies far away from its own outline.
    "bell": {"at": [90, 5], "outline": [[10, 40], [20, 40], [20, 50], [10, 50]]},
    # The second look does not agree with this one, and can read the name of the other.
    "lamp": {"at": [70, 40], "outline": [[65, 35], [75, 35], [75, 45], [65, 45]]},
    "logo": {"at": [50, 50], "outline": [[45, 45], [55, 45], [55, 55], [45, 55]]},
}
SETUP = """(()=>{
  if(window.origin==='null')return;
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  localStorage.setItem('lemmahop-device','d');
  window.asked=[];window.lessons=[];window.PLACES=""" + json.dumps(PLACES) + """;
  const json=(v)=>({answer:JSON.stringify(v),data:v,usage:{input:1,output:1}});
  window.given=(r)=>JSON.parse(r.prompt.split('\\n').find(l=>l.startsWith('{')));
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    if(cmd!=='tutor')return null;
    const r=data.request,s=r.system;asked.push(r);""" + core.PICTURES + """
    if(s.startsWith('You write lessons'))return json(lessons.shift());
    if(s.startsWith('You find things'))return json({found:given(r).wanted.map(name=>({name,sees:'a part',...PLACES[name]}))});
    if(s.startsWith('You check outlines'))return json({checks:given(r).outlined.map(({n,name})=>({n,inside:'a part',ok:name!=='lamp',readable:name==='logo'}))});
    if(s.startsWith('You test'))return json({errors:[],checks:given(r).steps.filter(x=>x.type==='check').map(x=>({step:x.step,answer:x.kind==='choice'?x.options[0]:'skip',doubt:''}))});
    throw {code:'failed',message:'Not today'}}}};
})()"""
COURSE = """() => {
  const row = (n) => ({ id: 't' + n, name: 'Idea ' + n, can: 'use idea ' + n, needs: [] }),
    first = { ...structuredClone(Courses.bundled('chance')).areas[0].lessons[0], ...row(1), concept: 'Idea 1', requires: [], cards: [],
      steps: [{ type: 'text', text: 'One.' }, { type: 'check', kind: 'explain', prompt: 'Why?', answer: 'Counting.', points: ['you count'] }] };
  Courses.add({ id: 'x', name: 'Bikes', pages: [], done: ['t1'], evidence: {}, areas: [{ source: 'p', name: 'P', biome: 'alpine', lessons: [first] }],
    library: [{ id: 'bike', name: 'Bike', shows: 'A bike.', kind: 'photo', ratio: 1.6, file: 'https://upload.wikimedia.org/bike.png', page: 'https://commons.wikimedia.org/wiki/File:Bike', by: 'Ada', licence: 'CC0', time: 1 }],
    plan: { device: 'd', write: 'paused', about: 'Bikes', paths: [{ id: 'p', name: 'P', biome: 'alpine', lessons: [row(1), row(2), row(3)] }] } });
  const bike = { kind: 'picture', picture: 'bike' }, text = (text) => ({ type: 'text', text }), more = { why: 'So it is.', hint: 'Look again.' },
    options = [{ text: 'Both turn' }, { text: 'None turns', why: 'They do.' }];
  window.steps = [text('A bike has two wheels and a saddle.'),
    { type: 'figure', ...bike, tour: [{ text: 'This is all of it.', show: [] }, { text: 'You sit on the **saddle**.', show: ['saddle'] }, { text: 'These are the wheels.', show: ['front wheel', 'rear wheel'] }, { text: 'It can ring.', show: ['bell'] }] },
    { type: 'check', kind: 'choice', prompt: 'What do these do?', figure: bike, point: ['front wheel', 'rear wheel'], options, correct: 0, ...more },
    { type: 'check', kind: 'choice', prompt: 'What is this?', figure: bike, point: ['lamp'], options, correct: 0, ...more },
    { type: 'check', kind: 'spot', prompt: 'Tap on the part that your foot pushes.', figure: bike, target: 'pedal', others: ['saddle', 'front wheel', 'bell'], ...more },
    { type: 'check', kind: 'spot', prompt: 'Tap on the logo.', figure: bike, target: 'logo', ...more },
    { type: 'check', kind: 'label', prompt: 'Name the marked parts.', figure: bike, parts: ['saddle', 'front wheel', 'rear wheel', 'lamp'], extra: ['chain', 'saddle'], ...more },
    { type: 'check', kind: 'explain', prompt: 'Why two wheels?', answer: 'To steer.', points: ['steering'] }];
  lessons.push({ concept: 'Bike', steps, cards: [{ ...steps[4], prompt: 'Where does the foot go?' }] });
}"""

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    context = browser.new_context(reduced_motion="reduce", viewport={"width": 1100, "height": 900})
    here = [True]
    context.route(re.compile(r"^https://\w+\.wikimedia\.org/"), lambda r: r.fulfill(body=png(160, 100, (120, 160, 200)), content_type="image/png", headers={"access-control-allow-origin": "*"}) if here[0] else r.abort())
    p = context.new_page()
    p.set_default_timeout(30000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.add_init_script(SETUP)
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    p.wait_for_function("!!window.Library")
    p.evaluate(COURSE)

    # --- one look finds the places, and a second one that sees the outlines agrees or not
    p.evaluate("void Writer.retry('x', 't2')")
    p.wait_for_function("Courses.lessons(Courses.get('x')).length === 2")
    looks = p.evaluate("asked.filter((r) => /^You (find things|check outlines)/.test(r.system)).map((r) => [r.system.slice(0, 9), r.image.length > 500, given(r)])")
    # The learner could read along, so the beginning is looked at first. Nothing is looked for twice.
    names = [n for kind, _, g in looks if kind == "You find " for n in g["wanted"]]
    assert sorted(names) == sorted(PLACES) and all(seen for _, seen, _ in looks), looks
    assert "bell" not in [x["name"] for kind, _, g in looks if kind != "You find " for x in g["outlined"]]
    assert "POINTING AT THINGS" in p.evaluate("asked.find((r) => r.system.startsWith('You write lessons')).system")
    # The tutor that tests the lesson knows what is outlined, but gets no coordinates.
    tested = p.evaluate("asked.find((r) => r.system.startsWith('You test')).prompt")
    assert '"point"' in tested and '"marks"' not in tested and '"outline"' not in tested, tested[:400]
    lesson = p.evaluate("Courses.lessons(Courses.get('x'))[1]")
    steps = lesson["steps"]
    assert [s.get("kind", "text") for s in steps] == ["text", "picture", "choice", "spot", "label", "explain"], steps
    assert [m["name"] for m in steps[1]["marks"]] == ["saddle", "front wheel", "rear wheel"] and len(steps[1]["tour"]) == 4
    assert steps[3]["others"] == ["saddle", "front wheel"] and steps[4]["parts"] == ["saddle", "front wheel", "rear wheel"] and steps[4]["extra"] == ["chain"], steps[4]
    assert steps[1]["marks"][0]["label"][0] < 0.42 and "label" not in steps[1]["marks"][1]
    assert lesson["cards"][0]["marks"]

    # --- a guided look, with the button at the bottom or its own
    p.evaluate("App.go('lesson', { course: 'x', lesson: 't2' })")
    main = p.locator("#deck .primary")
    tour, said = p.locator(".tour"), p.locator(".tour .stops > .now")
    p.wait_for_function("document.querySelector('.tour .picture img')?.naturalWidth === 160")
    assert said.text_content().strip() == "This is all of it." and "Next place" in main.inner_text()
    main.click()
    assert "saddle" in said.text_content().strip() and tour.locator(".tag").all_inner_texts() == ["saddle"]
    level = lambda: p.evaluate("(() => { const w = (s) => document.querySelector('.tour ' + s).getBoundingClientRect().width; return w('.sheet') / w('.stage'); })()")
    assert level() > 1.5, level()
    # The name stands on the thing or beside it, and inside of the picture.
    [tag, stage] = p.evaluate("['.tag', '.stage'].map((s) => { const b = document.querySelector('.tour ' + s).getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; })")
    assert stage[0] <= tag[0] and stage[1] <= tag[1] and tag[2] <= stage[2] and tag[3] <= stage[3], [tag, stage]
    tour.get_by_label("Next").click()
    assert sorted(tour.locator(".tag").all_inner_texts()) == ["front wheel", "rear wheel"]
    p.keyboard.press("Enter")
    # Nobody found the bell. What is said about it stays.
    assert said.text_content().strip() == "It can ring." and tour.locator(".tag").count() == 0 and "Continue" in main.inner_text()
    tour.get_by_role("button", name="Cover the names").click()
    marks = tour.locator(".tag")
    assert marks.all_inner_texts() == ["?"] * 3 and tour.locator(".cover").count() == 1
    marks.first.click()
    assert marks.all_inner_texts() == ["saddle", "?", "?"]
    marks.first.click()
    assert marks.all_inner_texts() == ["?"] * 3
    tour.get_by_role("button", name="Show the names").click()
    assert said.text_content().strip() == "It can ring."

    # --- a question about something that is outlined does not name it
    main.click()
    ask = p.locator(".step .check").last
    assert ask.locator(".board .line").count() == 2 and ask.locator(".tag").count() == 0
    ask.get_by_text("Both turn").click()
    main.click()

    # --- tapping in the picture
    ask = p.locator(".spotTask")
    p.wait_for_function("document.querySelector('.spotTask .picture img')?.naturalWidth === 160")

    def tap(x, y):
        ask.locator(".stage").scroll_into_view_if_needed()
        box = ask.locator(".sheet").bounding_box()
        p.mouse.click(box["x"] + x * box["width"], box["y"] + y * box["height"])

    assert main.is_disabled() and ask.locator(".cover").count() == 1
    tap(0.3, 0.2)
    main.click()
    assert "This is “saddle”. Look again." in p.locator(".feedback.wrong").inner_text() and ask.locator(".tag").all_inner_texts() == ["saddle"]
    # The pin moves with the keys as well, and what is typed survives a new page.
    tap(0.5, 0.7)
    ask.locator(".stage").focus()
    for _ in range(5):
        p.keyboard.press("ArrowDown")
    p.wait_for_function("Object.values(localStorage).some((v) => v.includes('[0.5,0.8]') || v.includes('0.5,0.8'))")
    main.click()
    p.locator(".feedback.right").last.wait_for()
    assert ask.locator(".tag").all_inner_texts() == ["pedal"]
    main.click()

    # --- marked places and their names
    ask = p.locator(".spotTask").last
    chips = ask.locator(".chips button")
    chips.first.wait_for()
    assert sorted(chips.all_inner_texts()) == ["chain", "front wheel", "rear wheel", "saddle"] and sorted(ask.locator(".tag").all_inner_texts()) == ["A", "B", "C"]
    # A letter is pressed first and gets the next name.
    where = p.evaluate("""(() => { const at = [...document.querySelectorAll('.spotTask')].at(-1), s = at.querySelector('.sheet').getBoundingClientRect(), out = {};
      for (const t of at.querySelectorAll('.tag')) { const b = t.getBoundingClientRect(), x = (b.left + b.width / 2 - s.left) / s.width, y = (b.top + b.height / 2 - s.top) / s.height;
        out[y < 0.4 ? 'saddle' : x > 0.5 ? 'front wheel' : 'rear wheel'] = t.textContent; } return out; })()""")

    def give(place, name):
        ask.locator(".tag", has_text=where[place]).click()
        ask.locator(".chips button", has_text=name).click()

    give("saddle", "saddle")
    give("front wheel", "rear wheel")
    give("rear wheel", "chain")
    main.click()
    assert ask.locator(".tag[data-state=wrong]").count() == 2 and ask.locator(".tag[data-state=right]").all_inner_texts() == [where["saddle"]]
    give("front wheel", "front wheel")
    give("rear wheel", "rear wheel")
    main.click()
    p.locator(".feedback.right").last.wait_for()
    assert ask.locator(".chips [data-state=right]").count() == 3

    # --- read again, all names stand in the picture
    p.evaluate("Courses.update('x', (c) => ({ ...c, done: ['t1', 't2'] })); App.go('lesson', { course: 'x', lesson: 't2' })")
    p.wait_for_function("document.querySelectorAll('details.check .board').length === 3")
    assert p.evaluate("[...document.querySelectorAll('details.check .board')].map((b) => [...b.querySelectorAll('.tag')].map((t) => t.textContent).sort().join())") == ["front wheel,rear wheel", "pedal", "front wheel,rear wheel,saddle"]

    # --- a device without the picture. Nobody has to find anything on it.
    here[0] = False
    phone = context.new_page()
    phone.set_default_timeout(30000)
    phone.on("pageerror", lambda e: errors.append(str(e)))
    phone.set_viewport_size({"width": 390, "height": 800})
    phone.add_init_script(SETUP)
    phone.goto(f"http://127.0.0.1:{server.server_port}/")
    phone.wait_for_function("!!window.Library")
    phone.evaluate("(step) => { const f = step.figure; Courses.update('x', (c) => ({ ...c, done: ['t1'], library: c.library.map((l) => ({ ...l, file: l.file + '?2' })), areas: c.areas.map((a) => ({ ...a, lessons: a.lessons.map((t) => t.id === 't2' ? { ...t, steps: [{ type: 'text', text: 'One.' }, step, t.steps.at(-1)] } : t) })) })); App.go('lesson', { course: 'x', lesson: 't2', fresh: true }); }", steps[3])
    phone.locator("#deck .primary").click()
    phone.get_by_text("This question needs its picture").wait_for()
    assert "A bike." in phone.locator(".board.gone").inner_text() and "pedal" in phone.locator(".feedback").inner_text()
    assert phone.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not errors, errors
    browser.close()
print("marks ok")
