"""A graph from the learner's own PDF stands in the lesson exactly as it was."""
import english
import shelf
import base64
import json
import os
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


def pdf(*pages):
    objects = ["<</Type/Catalog/Pages 2 0 R>>",
               f"<</Type/Pages/Kids[{' '.join(f'{4 + 2 * i} 0 R' for i in range(len(pages)))}]/Count {len(pages)}>>",
               "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"]
    for i, commands in enumerate(pages):
        objects += [f"<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Resources<</Font<</F1 3 0 R>>>>/Contents {5 + 2 * i} 0 R>>",
                    f"<</Length {len(commands)}>>\nstream\n{commands}endstream"]
    raw, offsets = b"%PDF-1.4\n", []
    for i, obj in enumerate(objects, 1):
        offsets.append(len(raw))
        raw += f"{i} 0 obj\n{obj}\nendobj\n".encode()
    pos = len(raw)
    raw += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode() + b"".join(f"{o:010} 00000 n \n".encode() for o in offsets)
    return raw + f"trailer\n<</Size {len(objects) + 1}/Root 1 0 R>>\nstartxref\n{pos}\n%%EOF".encode()


def say(x, y, text, size=11):
    return f"BT /F1 {size} Tf {x} {y} Td ({text}) Tj ET\n"


def paragraph(top):
    return "".join(say(60, top - 14 * i, "The more people wait in the queue the longer everybody has to stand there and " + "look.") for i in range(6))


# A red curve between two axes, its labels, a caption, and running text above and below.
GRAPH = (paragraph(740) + "2 w 200 420 m 200 620 l S 200 420 m 420 420 l S\n1 0 0 RG 3 w 200 430 m 300 440 380 500 410 610 c S\n"
         + say(190, 404, "0") + say(405, 404, "100") + say(270, 388, "load in percent") + say(200, 366, "Figure 1: Waiting time and load") + paragraph(320))
TUTOR = """(()=>{
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  window.calls=[];window.old=false;
  const say=(text)=>({type:'text',text}),
    check=(prompt,answer,more)=>({type:'check',kind:'number',prompt,answer,why:'Read it off.',hint:'Look.',...more}),
    explain={type:'check',kind:'explain',prompt:'Why does it rise?',answer:'There is no room left.',points:['no room'],hint:'Think.'};
  window.lesson={concept:'Queue',steps:[say('A till is busy.'),say('People wait.'),
      {type:'figure',kind:'original',number:1,shows:'A curve from 0 to 100 percent load that rises steeply at the end.',caption:'Look at the right end.'},
      check('At which load in percent does the curve end?',100,{figure:1}),
      {type:'figure',kind:'original',number:7,shows:'There is no such figure.'},
      say('It gets steep.'),check('How many curves are there?',1,{figure:1}),check('Which number is on the left?',0,{figure:5}),explain],
    cards:[check('At the right end, what is the load in percent?',100,{figure:1}),explain,check('How many lines are outlined?',1,{figure:1,point:['curve']})]};
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    if(cmd!=='tutor')return null;
    const r=data.request;calls.push(r);
    if(old&&r.image)throw JSON.stringify({code:'failed',message:'Update Claude Code to send pictures.'});
    const value=r.system.startsWith('You write lessons')?(r.image?lesson:{...lesson,steps:lesson.steps.filter(s=>!s.number)})
      :r.system.startsWith('You find things')?{found:[{name:'curve',sees:'red',at:[70,40],outline:[[20,60],[80,20],[90,20],[60,70]]}]}
      :r.system.startsWith('You check outlines')?{checks:[{n:1,inside:'red',ok:true,readable:false}]}
      :r.system.startsWith('You repair')?{changes:[{at:5,remove:true}]}
      :{errors:[],checks:JSON.parse(r.prompt.split('\\n')[1]).steps?.filter(s=>s.type==='check').map(s=>({step:s.step,answer:s.kind==='explain'?'room':({'At':'100','How':'1','Wh':'0'})[s.prompt.slice(0,2)]??(s.prompt.startsWith('How')?'1':'100'),doubt:''}))||[]};
    return {answer:JSON.stringify(value),data:value,usage:{input:1,output:1}}}}};
})()"""
COURSE = """async (raw) => {
  const file = new File([Uint8Array.from(atob(raw), (x) => x.charCodeAt(0))], 'Script.pdf', { type: 'application/pdf' }),
    [item] = await Material.files([file], () => true),
    page = await Material.save({ name: 'Script.pdf', text: item.text, original: file }),
    places = await Material.places(page);
  Courses.add(Writer.adopt({ id: 'q', name: 'Queues', pages: [page], done: [] }, { about: 'a', paths: [{ id: 'p', name: 'P', biome: 'alpine', lessons: [
    { id: 'l1', name: 'Load', can: 'read the curve', needs: [], from: [[page.id, 0]] }] }] }, {}));
  return places.map((x) => [x.where, x.number, x.last]) }"""



def read_on(p, selector):
    for _ in range(40):
        if p.locator(selector).count():
            return
        p.keyboard.press("Enter")
        p.wait_for_timeout(60)
    raise AssertionError(selector + " never came: " + p.inner_text("#lesson")[-600:])


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    p = browser.new_page(viewport={"width": 1100, "height": 900})
    p.set_default_timeout(20000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.add_init_script(TUTOR)
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    p.wait_for_function("window.Figures && Courses.all().length")
    # The second page holds only a drawing. No text says that it exists.
    drawing = "0 0 1 rg 150 300 300 200 re f\n"
    places = p.evaluate(COURSE, base64.b64encode(pdf(GRAPH, drawing, paragraph(700))).decode())
    assert places[0][1] == 1 and places[-1][1] == 3, places
    p.evaluate("Writer.write('q', 'l1').catch((e) => (window.failed = e.message + JSON.stringify(e.problems || '')))")
    p.wait_for_function("window.failed || Courses.find(Courses.get('q'), 'l1')")
    assert not p.evaluate("window.failed"), p.evaluate("window.failed")
    asked = p.evaluate("calls.find((r) => r.system.startsWith('You write lessons'))")
    offer = json.loads(asked["prompt"].split("\n")[1])["originals"]
    assert [o["where"] for o in offer] == ["Script.pdf · Page 1", "Script.pdf · Page 2"], offer
    assert "load in percent" in offer[0]["words_in_it"] and "Figure 1: Waiting time" in offer[0]["words_in_it"] and "people wait" not in offer[0]["words_in_it"], offer
    assert "FIGURES FROM THEIR MATERIAL" in asked["system"] and base64.b64decode(asked["image"])[1:4] == b"PNG"
    if os.environ.get("SHOTS"):
        open(os.environ["SHOTS"] + "/figure-sheet.png", "wb").write(base64.b64decode(asked["image"]))
    # The second reader and the repair see the same picture and the same numbers.
    solved = p.evaluate("calls.find((r) => r.system.startsWith('You test a lesson'))")
    steps = json.loads(solved["prompt"].split("\n")[1])["steps"]
    assert solved["image"] == asked["image"] and "not from \"shows\"" in solved["system"]
    assert steps[2]["number"] == 1 and "from" not in steps[2] and steps[6]["figure"] == 1 and "figure" not in steps[7], steps
    fixed = p.evaluate("calls.find((r) => r.system.startsWith('You repair'))")
    assert fixed["image"] == asked["image"] and "Step 5" in fixed["prompt"], fixed["prompt"]
    # The lesson remembers the place, not the picture.
    made = p.evaluate("Courses.find(Courses.get('q'), 'l1').lesson")
    figure = made["steps"][2]
    assert figure["from"]["at"] == 1 and figure["from"]["where"] == "Script.pdf · Page 1" and "number" not in figure and len(json.dumps(made)) < 9000, figure
    x, y, w, h = figure["from"]["box"]
    assert .25 < x < .34 and .18 < y < .24 and .68 < x + w < .76 and .53 < y + h < .56, figure["from"]
    assert [s.get("number") for s in made["steps"]] == [None] * len(made["steps"]) and made["cards"][0]["figure"]["from"] == figure["from"]
    assert "caption" in figure and "caption" not in made["cards"][0]["figure"]
    # Something in a figure can be outlined as well. The tutor that looks for it gets the figure alone.
    [point] = [s for s in made["cards"] if s.get("point")]
    look = p.evaluate("calls.find((r) => r.system.startsWith('You find things'))")
    assert point["figure"]["from"] == figure["from"] and [m["name"] for m in point["marks"]] == ["curve"] and base64.b64decode(look["image"])[:3] == b"\xff\xd8\xff" and look["image"] != asked["image"], point
    # In the lesson the red curve is really there.
    p.evaluate("App.go('lesson', { course: 'q', lesson: 'l1', fresh: true })")
    p.wait_for_selector("#lesson")
    read_on(p, "#lesson .original")
    red = """async (img) => { await img.decode(); const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 60) n++; return [c.width, n] }"""
    p.wait_for_function("document.querySelector('#lesson .original img')?.src")
    width, points = p.locator("#lesson .original img").first.evaluate(red)
    assert width == 1400 and points > 2000, (width, points)
    assert "rises steeply" in p.locator("#lesson .original img").first.get_attribute("alt")
    if os.environ.get("SHOTS"):
        p.screenshot(path=os.environ["SHOTS"] + "/figure-lesson.png")
    # Up close: the wheel zooms to the place under it, the file is drawn finer, and Escape leads back.
    p.locator("#lesson .original img").first.click()
    p.wait_for_selector(".viewer[open] .sheet img")
    size = "(() => { const b = document.querySelector('.viewer .sheet').getBoundingClientRect(); return [b.x, b.y, b.width, b.height] })()"
    p.wait_for_function("document.querySelector('.viewer').getAnimations().length === 0")
    small, spot = p.evaluate(size), [700, 300]
    p.mouse.move(*spot)
    zoomed = []
    # Until it is wider than the window it stays in the middle. From then on the place under the mouse does not move.
    for more in (3, 2):
        for _ in range(more):
            p.mouse.wheel(0, -120)
        p.wait_for_function(f"{size}[2] > {(zoomed or [small])[-1][2]} * 1.3 ** {more}")
        zoomed.append(p.evaluate(size))
    before, big = zoomed
    at = [[(spot[i] - v[i]) / v[i + 2] for i in (0, 1)] for v in zoomed]
    assert all(abs(x - y) < .005 for x, y in zip(*at)), (at, zoomed)
    p.wait_for_selector(".viewer .sheet canvas[role=img]")
    assert p.evaluate("document.querySelector('.viewer .sheet canvas').width") > 3000
    p.mouse.down()
    p.mouse.move(spot[0] - 120, spot[1] - 60, steps=4)
    p.mouse.up()
    moved = p.evaluate(size)
    assert abs(big[0] - 120 - moved[0]) < 2 and abs(big[1] - 60 - moved[1]) < 2, (big, moved)
    if os.environ.get("SHOTS"):
        p.screenshot(path=os.environ["SHOTS"] + "/figure-close.png")
    # Never past its edge, and all of it again with a key.
    p.mouse.down()
    p.mouse.move(-4000, spot[1], steps=2)
    p.mouse.up()
    edge = p.evaluate(size)
    assert abs(edge[0] + edge[2] - 1100) < 2, edge
    p.keyboard.press("0")
    p.wait_for_function(f"Math.abs({size}[2] - {small[2]}) < 1")
    p.keyboard.press("Escape")
    p.wait_for_selector(".viewer", state="detached")
    p.locator("#lesson .original [aria-label='Look closer']").first.click()
    p.click(".viewer [aria-label='Zoom in (+)']")
    p.wait_for_function("document.querySelector('.viewer output').textContent === '150 %'")
    p.click(".viewer [aria-label='Close']")
    p.wait_for_selector(".viewer", state="detached")
    p.locator("#lesson .from button").first.click()
    p.wait_for_selector("#sourceReader canvas[aria-label='Script.pdf · Page 1']")
    p.click("#sourceReader [aria-label='Close']")
    p.click("#deck .primary")
    # Pip looks at the figure they have in front of them. The text next to it says nothing about it.
    p.click("#askPip")
    p.fill("#askForm textarea", "Why does the red curve bend?")
    p.press("#askForm textarea", "Enter")
    p.wait_for_function("calls.at(-1).system.startsWith('You are Pip')")
    sent = p.evaluate("calls.at(-1)")
    question = json.loads(sent["prompt"].split("\n")[1])
    assert question["picture_shows"] == "Script.pdf · Page 1" and base64.b64decode(sent["image"])[1:4] == b"PNG", question
    assert "rises steeply" in sent["prompt"] and figure["from"]["page"] not in sent["prompt"], json.dumps(question)[:2500]
    p.click("[aria-label='Close Pip']")
    # The question further down brings the figure along.
    for answer in ("100", "1"):
        read_on(p, "#lesson .check input:not([disabled])")
        box = p.locator("#lesson .check").filter(has=p.locator("input:not([disabled])"))
        # Not twice in a row. A caption could give the answer away.
        assert box.locator(".original").count() == (answer == "1"), answer
        assert box.locator("figcaption").count() == 0
        p.fill("#lesson .check input:not([disabled])", answer)
        p.keyboard.press("Enter")
    # Weeks later the review shows the figure above the question.
    p.evaluate("""() => { Courses.update('q', (c) => ({ ...c, done: ['l1'], evidence: { l1: [{ time: 1, result: true, type: 'recall', q: 0 }] } })); App.go('lesson', { recall: [{ course: 'q', lesson: 'l1' }] }) }""")
    p.wait_for_selector("#lesson .check .original img[src]")
    assert "what is the load in percent" in p.inner_text("#lesson .check")
    # On another device the file is missing. The description takes its place.
    p.evaluate("""() => { const c = structuredClone(Courses.get('q')), l = c.areas[0].lessons[0]; for (const s of l.steps) if (s.from) s.from.page = 'elsewhere';
      Courses.add({ ...c, id: 'q2', name: 'Copy' }); App.go('lesson', { course: 'q2', lesson: 'l1', fresh: true }) }""")
    read_on(p, "#lesson .original.gone")
    assert "rises steeply" in p.inner_text("#lesson .original.gone") and "on the device where you added" in p.inner_text("#lesson .original.gone")
    # An old Claude Code takes no pictures. The lesson is written without them.
    p.evaluate("""async () => { old = true; calls.length = 0; const c = Courses.get('q');
      Courses.update('q', (c) => ({ ...c, plan: { ...c.plan, paths: [{ ...c.plan.paths[0], lessons: [...c.plan.paths[0].lessons, { id: 'l2', name: 'Again', can: 'x', needs: [], from: c.plan.paths[0].lessons[0].from }] }] } }));
      await Writer.write('q', 'l2') }""")
    second = p.evaluate("Courses.find(Courses.get('q'), 'l2').lesson.steps")
    assert not [s for s in second if s.get("kind") == "original" or s.get("figure")], second
    assert not errors, errors
    browser.close()
print("Original figures passed")
