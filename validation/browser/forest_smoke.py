"""The course map and the ten lessons of the bundled course: move on the map, ask about a passage, solve everything, sync two devices."""
import english
from saves import NEWS
import shelf
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
import json
import shutil
from playwright.sync_api import sync_playwright

root = Path("examples/chance")
manifest = json.loads((root / "course.json").read_text())
paths = [json.loads((root / entry["file"]).read_text()) for entry in manifest["paths"]]
lessons = [[{**t, "id": f"{entry['id']}-{i + 1}"} for i, t in enumerate(path["lessons"])] for entry, path in zip(manifest["paths"], paths)]
COURSE = manifest["id"]


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{server.server_port}/"
# Production sync with a simulated Any. window.remote is what the space holds.
CONNECT = """saved => {
  window.remote = saved;
  Progress.connect({network:"official", account:"test", space:"s", name:"Study"},
    async (op, data) => {
      if (window.unreachable) throw Error("Cannot reach Any on port 21323");
      if (op === "resume") return NEWS(window.remote, data);
      if (op !== "checkpoint") throw Error(op);
      window.remote = structuredClone({...data, version:crypto.randomUUID()});
      return { version: data.note ? window.remote.version : null };
    });
}""".replace("NEWS", NEWS)


def session(work, width=1180, height=920, storage=None):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        p = browser.new_page(viewport={"width": width, "height": height}, reduced_motion="reduce")
        p.set_default_timeout(30000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        p.goto(URL)
        shelf.examples(p)
        if storage:
            p.evaluate("rows=>{for(const [k,v] of Object.entries(rows))localStorage.setItem(k,v)}", storage)
            p.reload()
        result = work(p)
        assert not errors, errors
        browser.close()
        return result


def fits(p):
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")


def unfocus(p):
    p.evaluate("document.activeElement.blur()")


def open_map(p):
    p.click(f"#today .courseCard button.open:has-text('{manifest['name'][:20]}')")
    p.wait_for_selector("#course:not([hidden]) .stop")


def stop(p, lesson):
    return p.locator(f"#map .stop[data-stop='{lesson['id']}']")


def center(p, lesson):
    box = stop(p, lesson).bounding_box()
    return box["x"] + box["width"] / 2, box["y"]


def spots(p):
    """Where every lesson stands when the whole map is in view."""
    p.click("#mapTools [aria-label='Show the whole map']")
    p.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")
    return p.locator("#map .stop").evaluate_all("all=>all.map(b=>[b.dataset.stop,b.style.transform])")


# --- the map ------------------------------------------------------------------------
def travel(p):
    flat = [t for path in lessons for t in path]
    open_map(p)
    stops = p.locator("#map .stop")
    assert [s["name"] for s in flat] == stops.locator("span:first-child").all_text_contents()
    assert p.locator(".stop[data-state=next]").get_attribute("data-stop") == flat[0]["id"]
    assert p.locator(".stop[data-state=ahead]").count() == 9
    assert p.locator("#map .islandName").count() == 2
    assert "Next lesson" in p.inner_text("#stopCard") and flat[0]["name"] in p.inner_text("#stopCard")
    assert p.eval_on_selector("#map", "m=>m.clientWidth===innerWidth && m.getBoundingClientRect().bottom<=innerHeight")
    fits(p)
    # Keys walk along the lessons and never past the ends.
    p.keyboard.press("ArrowLeft")
    assert flat[0]["name"] in p.inner_text("#stopCard")
    for t in flat[1:3]:
        p.keyboard.press("ArrowRight")
        assert t["name"] in p.inner_text("#stopCard h2") and "Not started" in p.inner_text("#stopCard")
        assert stop(p, t).get_attribute("aria-pressed") == "true"
    # The card must never cover the lesson it describes.
    for size in ((1180, 920), (820, 700), (390, 844)):
        p.set_viewport_size({"width": size[0], "height": size[1]})
        fits(p)
        for t in flat:
            stop(p, t).evaluate("b=>b.click()")
            p.wait_for_function("""id => {
              const b=document.querySelector(`.stop[data-stop="${id}"]`).getBoundingClientRect(), c=stopCard.getBoundingClientRect()
              const x=b.x+b.width/2, y=b.y+4
              return x>0 && x<innerWidth && y>60 && y<innerHeight && !(x>c.left && x<c.right && y>c.top && y<c.bottom)
            }""", arg=t["id"])
    p.set_viewport_size({"width": 1180, "height": 920})
    # Zoom with buttons, keys and the wheel, which keeps the point under the pointer in place.
    p.click("#mapTools [aria-label='Show the whole map']")
    a, b = lessons[0][2], lessons[0][4]
    wide = lambda: abs(center(p, a)[0] - center(p, b)[0])

    def until(test):
        for _ in range(100):
            if test():
                return True
            p.wait_for_timeout(20)
        raise AssertionError("The map did not move as expected")
    p.wait_for_timeout(60)
    whole = wide()
    p.click("#mapTools [aria-label='Zoom in']")
    until(lambda: wide() > whole * 1.2)
    p.click("#mapTools [aria-label='Zoom out']")
    until(lambda: abs(wide() - whole) < 2)
    p.keyboard.press("+")
    until(lambda: wide() > whole * 1.2)
    p.keyboard.press("0")
    until(lambda: abs(wide() - whole) < 2)
    bounds = p.locator("#map").bounding_box()
    x, y = bounds["x"] + bounds["width"] - 60, bounds["y"] + 90
    p.mouse.move(x, y)
    old = center(p, a), center(p, b)
    p.mouse.wheel(0, -120)
    until(lambda: wide() > whole * 1.1)
    new = center(p, a), center(p, b)
    scale = (new[0][0] - new[1][0]) / (old[0][0] - old[1][0])
    assert abs(new[0][0] - x - scale * (old[0][0] - x)) < 1.5
    p.mouse.down()
    p.mouse.move(x - 55, y + 25, steps=4)
    p.mouse.up()
    until(lambda: abs(center(p, a)[0] - new[0][0] + 55) < 1.5 and abs(center(p, a)[1] - new[0][1] - 25) < 1.5)
    # A press on the picture above a name selects it, a second one on the name opens the lesson.
    p.keyboard.press("0")
    until(lambda: abs(wide() - whole) < 2)
    x, y = center(p, lessons[0][2])
    p.mouse.click(x, y - 24)
    assert lessons[0][2]["name"] in p.inner_text("#stopCard h2")
    stop(p, lessons[0][2]).evaluate("b=>b.click()")
    assert p.is_visible("#lesson") and p.inner_text("#lesson h1") == lessons[0][2]["name"]
    p.click("#back")
    assert lessons[0][2]["name"] in p.inner_text("#stopCard h2")
    assert "Continue" in p.inner_text("#stopCard .primary")
    # The list beside the map.
    p.click("#courseTabs button:has-text('Contents')")
    assert [path["name"] for path in paths] == p.locator("#sidePanel h3").all_inner_texts()
    assert p.locator("#sidePanel details .lessonRow").count() == 10
    assert manifest["about"] in p.inner_text("#sidePanel")
    # Only the path somebody is on is unfolded. The others show their name and size.
    folds = p.locator("#sidePanel details")
    unfolded = lambda: folds.evaluate_all("all=>all.map(d=>d.open)")
    assert unfolded() == [True] + [False] * (len(paths) - 1), unfolded()
    assert p.locator("#sidePanel details .lessonRow:visible").count() == len(lessons[0])
    p.locator("#sidePanel summary").nth(1).focus()
    p.keyboard.press("Enter")
    assert unfolded()[1]
    p.click(f"#sidePanel .lessonRow:has-text('{lessons[1][3]['name']}')")
    # What somebody folds or unfolds stays that way when the list is drawn again.
    p.locator("#sidePanel summary").nth(0).click()
    p.wait_for_timeout(50)
    p.evaluate("App.redraw()")
    assert unfolded()[:2] == [False, True], unfolded()
    # Choosing a stop on the map unfolds its path.
    stop(p, lessons[0][1]).evaluate("b=>b.click()")
    p.evaluate("App.redraw()")
    assert unfolded()[0]
    p.click(f"#sidePanel .lessonRow:has-text('{lessons[1][3]['name']}')")
    assert lessons[1][3]["name"] in p.inner_text("#stopCard h2") and p.is_visible("#sidePanel")
    unfocus(p)
    p.keyboard.press("Escape")
    assert p.is_hidden("#sidePanel") and p.is_visible("#course")
    p.set_viewport_size({"width": 390, "height": 844})
    p.click("#courseTabs button:has-text('Contents')")
    fits(p)
    p.click(f"#sidePanel .lessonRow:has-text('{lessons[0][1]['name']}')")
    assert p.is_hidden("#sidePanel") and lessons[0][1]["name"] in p.inner_text("#stopCard h2")
    unfocus(p)
    p.keyboard.press("Escape")
    assert p.is_visible("#today")
    print("Map, zoom, drag, keys and contents passed")


# --- dry land turns green -----------------------------------------------------------
def growth(p):
    """Around a stone the land is sand until its lesson is learned, and green from then on."""
    p.evaluate("""() => { window.sand = () => {
          const c = document.querySelector("#map canvas"), g = c.getContext("2d"), k = c.width / c.clientWidth;
          return [...document.querySelectorAll("#map .stop")].map((b) => {
            const [x, y] = b.style.transform.match(/-?[\\d.]+/g).map(Number),
              { data } = g.getImageData((x - 50) * k, (y - 90) * k, 100 * k, 110 * k);
            let warm = 0;
            for (let i = 0; i < data.length; i += 4) warm += data[i] > data[i + 1];
            return warm / (data.length / 4) > 0.5;
          });
        } }""")

    def sand():
        p.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")
        return p.evaluate("sand()")

    learn = lambda i: p.evaluate(
        "([c, id]) => Courses.update(c, (c) => Memory.rate({ ...c, done: [...c.done, id] }, id, 3))", [COURSE, lessons[0][i]["id"]])
    n = len(lessons[0])
    open_map(p)
    p.click("#mapTools [aria-label='Show the whole map']")
    p.wait_for_timeout(60)
    assert sand()[:n] == [True] * n, sand()
    for i in (0, 1):
        learn(i)
    p.evaluate("App.redraw()")
    assert sand()[:n] == [False] * 2 + [True] * (n - 2), sand()
    # Right after a lesson the green runs out from its stone. Later recalls leave the land as it is.
    p.emulate_media(reduced_motion="no-preference")
    learn(2)
    # Watched from inside the page, because a busy computer can miss the moment.
    seen = p.evaluate("""async ([id, celebrate]) => { App.go('course', { id, celebrate });
      const seen = [], frame = () => new Promise((r) => requestAnimationFrame(r)); await frame(); await frame();
      for (const end = performance.now() + 400; performance.now() < end; await frame()) seen.push(sand()[2]);
      return seen }""", [COURSE, lessons[0][2]["id"]])
    assert seen[0], seen
    p.wait_for_function("id => document.querySelector(`.stop[data-stop='${id}']`).ariaPressed === 'true'", arg=lessons[0][3]["id"])
    p.wait_for_timeout(900)
    assert sand()[:n] == [False] * 3 + [True] * (n - 3), sand()
    p.evaluate("([c, id]) => Courses.update(c, (c) => Memory.rate(c, id, 3))", [COURSE, lessons[0][2]["id"]])
    p.evaluate("([id, celebrate]) => { App.go('today'); App.go('course', { id, celebrate }) }", [COURSE, lessons[0][2]["id"]])
    p.wait_for_timeout(150)
    assert not sand()[2]
    print("Dry and green land passed")


# --- words and formulas in a lesson ----------------------------------------------------
def passages(p):
    asks = []

    def reply(route):
        asks.append(route.request.post_data_json["messages"][-1]["content"])
        text = "Think of $P(Y)$ as a **probability**. <img src=x>\n\n- Time saved\n- Errors avoided"
        rows = [json.dumps({"choices": [{"delta": {"content": part}}]}) for part in (text[:20], text[20:])]
        route.fulfill(content_type="text/event-stream", body="".join(f"data: {r}\n\n" for r in rows) + "data: [DONE]\n\n")
    p.route("**/v1/chat/completions", reply)
    p.evaluate("""url => localStorage.setItem("lemmahop-studio-1", JSON.stringify({tutor:{provider:"api",url,model:"test"}}))""", URL + "v1/chat/completions")
    p.reload()
    # One more step with a formula in it, as if the lesson had been written again.
    p.evaluate("""() => { const l = structuredClone(Courses.lessons(Courses.get("chance"))[0]);
      l.steps.splice(1, 0, { type: "text", text: "The chance of an illness is written as $P(K)$." });
      Courses.update("chance", c => ({ ...c, rewrites: { [l.id]: l } })) }""")
    open_map(p)
    p.click("#stopCard .primary")
    paragraph = p.locator("#lesson .step.text p").first
    paragraph.dblclick(position={"x": 12, "y": 12})
    p.wait_for_selector("#askPassage")
    quote = p.evaluate("getSelection().toString().trim()")
    assert quote and not asks, "Nothing is sent before the learner asks"
    before = p.evaluate("scrollY")
    p.click("#askPassage")
    assert p.inner_text("#talk .quoted") == quote
    p.fill("#dock textarea", "What does that mean?")
    p.keyboard.press("Enter")
    p.wait_for_selector("#talk .prose .katex")
    assert p.locator("#talk .prose li").count() == 2 and p.locator("#talk .prose strong").count() == 1
    assert not p.locator("#talk img").count(), "A reply cannot load pictures"
    assert f'"they_marked_this_text":{{"text":"{quote}"' in asks[0] and "What does that mean?" in asks[0]
    assert paths[0]["lessons"][0]["steps"][0]["text"] in asks[0]
    p.wait_for_selector("#dock .starters button:has-text('Explain it another way')")
    p.fill("#dock textarea", "An example?")
    p.click("#askForm button[aria-label=Ask]")
    p.wait_for_function("document.querySelectorAll('#talk .prose').length===2")
    assert '"conversation":[{"learner":"What does that mean?"' in asks[1] and "they_marked_this_text" not in asks[1]
    p.locator("#talk button:text-is('Keep in my notes')").first.click()
    assert "What does that mean?" in p.input_value("#notes textarea")
    p.focus("#dock textarea")
    p.keyboard.press("Escape")
    assert p.is_hidden("#dock") and p.evaluate("scrollY") == before
    # Part of a formula is quoted as its source. The keyboard works as well.
    symbol = p.locator("#lesson .step.text .katex-html .mathnormal")
    checks = [s for s in lessons[0][0]["steps"] if s["type"] == "check"]
    while not symbol.count():
        box = p.locator("#lesson div.check:not(:has(.feedback))")
        if box.count():
            solve(p, box, checks.pop(0))
        p.click("#deck .primary")
    symbol.first.evaluate("node=>getSelection().selectAllChildren(node)")
    p.wait_for_selector("#askPassage")
    p.keyboard.press("Alt+Enter")
    source = symbol.first.evaluate("n=>n.closest('.katex').querySelector('annotation').textContent")
    assert json.dumps("$" + source + "$")[1:-1] in json.dumps(p.locator("#talk .quoted").last.locator("annotation").first.evaluate("n=>'$'+n.textContent+'$'"))
    p.fill("#dock textarea", "What is this?")
    p.keyboard.press("Enter")
    p.wait_for_function("document.querySelectorAll('#talk .prose').length===3")
    assert '"text":' + json.dumps("$" + source + "$") in asks[2]
    p.focus("#dock textarea")
    p.keyboard.press("Escape")
    p.click("#back")
    # A known idea in a text opens a refresher and returns to the same place.
    stop(p, lessons[1][1]).evaluate("b=>b.click()")
    p.click("#stopCard .primary")
    link = p.locator("#lesson .conceptLink").filter(has_text="nearest neighbor")
    p.click("#deck .primary")
    solve(p, p.locator("#lesson div.check"), lessons[1][1]["steps"][1])
    p.click("#deck .primary")
    assert link.count() == 1
    link.focus()
    y, known = p.evaluate("[scrollY, JSON.stringify(Courses.current())]")
    p.keyboard.press("Enter")
    assert p.inner_text("#conceptName") == lessons[1][0]["name"]
    p.click("#conceptReader > details > summary")
    p.locator("#conceptReader > details p").first.wait_for()
    p.keyboard.press("Escape")
    p.wait_for_selector("#conceptReader", state="detached")
    assert p.evaluate("[scrollY, JSON.stringify(Courses.current())]") == [y, known]
    assert link.evaluate("e=>e===document.activeElement")
    # Inline matrices need their own line, including on a phone.
    for width in (390, 1180):
        p.set_viewport_size({"width": width, "height": 920})
        fine = p.evaluate(r"""async()=>{
          const p=document.createElement("p")
          document.querySelector("#lesson .step.text").append(p)
          showMath(p,String.raw`Use 1 for ink. $X=\begin{pmatrix}1&1&1\\0&0&1\\0&1&0\end{pmatrix}$ The label is $y=7$.`)
          await document.fonts.ready
          const [matrix,label]=p.querySelectorAll(".katex")
          const bounds=matrix.getBoundingClientRect()
          const range=new Range()
          range.selectNodeContents(p.firstChild)
          const above=range.getBoundingClientRect().bottom
          range.selectNodeContents(matrix.parentElement.nextSibling)
          const below=range.getBoundingClientRect().top
          const bracket=matrix.querySelector(".delimsizing svg")
          const fits=above<=bounds.top && below>=bounds.bottom &&
            (!bracket || Math.abs(bracket.getBoundingClientRect().top-bracket.parentElement.getBoundingClientRect().top)<1) &&
            p.scrollWidth<=p.clientWidth && getComputedStyle(label).display==="inline"
          const seen=[above,bounds.top,bounds.bottom,below,p.scrollWidth,p.clientWidth]
          p.remove()
          return fits || seen
        }""")
        assert fine is True, f"Matrix at {width}: {fine}"
    print("Passages, formulas, refreshers and matrices passed")


# --- solving lessons -------------------------------------------------------------------
def solve(p, box, s):
    kind = s["kind"]
    if kind == "choice":
        return box.locator(f".option[data-index='{s['correct']}']").click()
    if kind in ("number", "gap"):
        box.locator("input").fill(str(s["answer"] if kind == "number" else s["accept"][0]))
        return p.keyboard.press("Enter")
    if kind == "code":
        box.locator(".cm-content").fill(s["solution"])
        p.click("#deck .primary")
        return box.locator(".feedback.right").wait_for(timeout=60000)
    if kind == "sort":
        for i, item in enumerate(s["items"]):
            box.locator(f"[data-item='{i}'] button").nth(item["bin"]).click()
    if kind == "order":
        while True:
            at = box.evaluate("""(box,items)=>{const plain=items.map(t=>{const e=document.createElement("span");showMath(e,t);return e.textContent})
              const now=[...box.querySelectorAll("li .text")].map(x=>plain.indexOf(x.textContent)); return now.findIndex((v,j)=>j&&now[j-1]>v)}""", s["items"])
            if at < 0:
                break
            box.locator("li").nth(at).locator("[aria-label='Move up']").click()
    if kind == "explain":
        box.locator("textarea").fill("In my own words")
        p.keyboard.press("Enter")
        assert s["answer"].split("$")[0].split("**")[0][:20] in box.inner_text()
        return box.locator(".grades button:has-text('Got it')").click()
    p.click("#deck .primary")


def play(p, t, miss=False):
    """Read and answer until the lesson ends. With miss, the first question goes wrong and must come back."""
    queue = [s for s in t["steps"] if s["type"] == "check"]
    open_check = p.locator("#lesson div.check:not(:has(.feedback))")
    asked = right = 0
    while not p.locator("#lesson .finish").count():
        if not open_check.count():
            p.keyboard.press("Enter")
            continue
        s, box = queue.pop(0), p.locator("#lesson div.check").last
        again = s.get("again")
        if again:
            assert "One more look" in box.inner_text()
        if miss and not s.get("guess") and s["kind"] == "choice":
            miss = False
            asked += 1
            wrong = (s["correct"] + 1) % len(s["options"])
            box.locator(f".option[data-index='{wrong}']").click()
            assert s["options"][wrong]["why"][:15].split("$")[0] in box.inner_text() and s["why"][:30].split("$")[0] not in box.inner_text()
            solve(p, box, s)
            assert "Now it fits" in box.inner_text()
            queue.insert(len(queue) - 1, {**s, "again": True})
            continue
        solve(p, box, s)
        if s["kind"] != "explain" and not s.get("guess"):
            assert box.locator(".feedback.right").count(), s["prompt"]
            asked, right = asked + (not again), right + (not again)
    assert not queue and not p.locator("#lesson .katex-error").count()
    # A picture has one frame and keeps its distance to what follows.
    assert p.evaluate("""[...document.querySelectorAll('#lesson .step.figure')].map(getComputedStyle)
      .every(s => s.borderTopWidth === '0px' && s.marginBottom === '24px')""")
    said = p.inner_text("#lesson .finish")
    assert (f"All {asked} questions right" if asked == right else f"{right} of {asked} right") in said, said
    assert t["name"] in said and "Planted" in said


def study(p, n, other=None):
    p.evaluate(CONNECT, None)
    p.wait_for_function("document.querySelector('#sync').textContent.startsWith('Saved in Any')")
    shelf.examples(p)
    if other:
        p.evaluate("window.unreachable = true")
    open_map(p)
    first = spots(p)
    stop(p, lessons[n][0]).evaluate("b=>b.click()")
    p.click("#stopCard .primary")
    for i, t in enumerate(lessons[n]):
        assert p.inner_text("#lesson h1") == t["name"]
        play(p, t, miss=not i)
        if i == 4:
            break
        if n:
            p.click("#back")
            stop(p, lessons[n][i + 1]).evaluate("b=>b.click()")
            p.click("#stopCard .primary")
        elif i:
            p.click("#deck button:has-text('Next lesson')")
        else:
            # Through the map: the finished lesson has grown, then the next one is offered.
            p.click("#deck button:text-is('Map')")
            p.wait_for_selector(f".stop[data-stop='{t['id']}'][data-state=known]")
            p.wait_for_selector(f"#stopCard h2:text-is('{lessons[n][1]['name']}')")
            p.click("#stopCard .primary")
    # The end of a path invites to explain all of it.
    p.click(f"#lesson button:has-text('Explain “{paths[n]['name']}” to Lemma')")
    assert p.is_visible("#teach")
    p.click("#back")
    assert p.locator("#map .stop[data-state=known]").count() == 5
    storage = p.evaluate("({...localStorage})")
    if other:
        # Back online. Five lessons from here and five from the other device become ten.
        p.wait_for_function("document.querySelector('#sync').textContent.startsWith('Not synced')")
        place, remote, _ = other.result()
        assert place == first, "Lessons keep their place on the map"
        p.evaluate("saved => { window.remote = saved; window.unreachable = false; Progress.retry() }", remote)
        done = 10
    else:
        done = 5
    p.wait_for_function("n => window.remote?.progress.courses?.find(c=>c.id==='chance').done.length===n", arg=done)
    assert p.is_hidden("#resolve")
    if other:
        assert p.locator("#map .stop[data-state=known]").count() == 10 and "10 of 10 lessons" in p.inner_text("#where")
        assert first == spots(p)
    print(f"Five lessons of “{paths[n]['name']}” passed")
    return first, p.evaluate("window.remote"), storage


def restart(p, first, remote):
    """The app was closed before it could sync. Both devices still merge. Only a real contradiction asks."""
    p.evaluate(CONNECT, remote)
    p.wait_for_function("document.querySelector('#sync').textContent.startsWith('Saved')")
    assert p.is_hidden("#resolve")
    # Two different notes cannot be merged, also not after a restart.
    other = p.evaluate("({...window.remote, note:'From the other device', version:'other'})")
    p.evaluate("""() => { window.unreachable = true; const n = document.querySelector('#notes textarea');
      n.value = 'From this device'; n.dispatchEvent(new Event('input')) }""")
    p.reload()
    p.evaluate(CONNECT, other)
    p.wait_for_selector("#resolve")
    # Whoever decides later is left alone, and the cloud still leads there.
    p.click("#resolve button")
    p.click(".versions button:has-text('Decide later')")
    p.wait_for_selector(".versions", state="detached")
    assert p.is_hidden("#resolve") and p.get_attribute("#syncState", "data-stage") == "choice"
    p.click("#syncState")
    assert "Field notes" in p.inner_text(".versions") and "From this device" in p.inner_text(".versions")
    p.check(".versions input[value=other]")
    p.click(".versions .primary")
    assert p.input_value("#notes textarea") == "From the other device"
    open_map(p)
    p.wait_for_function("document.querySelectorAll('#map .stop[data-state=known]').length===10")
    assert p.is_hidden("#resolve") and first == spots(p)
    memory = p.evaluate("Courses.get('chance').memory")
    assert set(memory) == {t["id"] for path in lessons for t in path}
    # A path that grew from a lesson, as the writer stores it.
    p.evaluate("""t => Courses.update("chance", c => ({...c, areas:[...(c.areas||[]).filter(a=>a.source!=="new-path"),
      {source:"new-path", name:"Extra path", parent:"chance-1-4", biome:"marsh", lessons:[{...t, id:"new-1", name:"New question"}]}]}))""", lessons[0][0])
    p.wait_for_function("window.remote.progress.courses.find(c=>c.id==='chance').areas?.some(a=>a.source==='new-path')")
    saved = p.evaluate("window.remote")
    p.evaluate("localStorage.clear()")
    p.reload()
    p.evaluate(CONNECT, saved)
    p.wait_for_function("document.querySelector('#sync').textContent.startsWith('Saved')")
    open_map(p)
    assert p.locator("#map .stop").count() == 11 and p.locator("#map .islandName").count() == 3
    assert p.locator(".stop[data-state=next]").get_attribute("data-stop") == "new-1"
    assert "New question" in p.inner_text("#stopCard")
    p.set_viewport_size({"width": 390, "height": 844})
    fits(p)
    p.keyboard.press("0")
    p.wait_for_function("[...document.querySelectorAll('#map .stop')].every(b=>b.style.visibility!=='hidden')")
    # A learned lesson opens as a page to read, with the answers folded away.
    stop(p, lessons[0][4]).evaluate("b=>b.click()")
    assert "Learned" in p.inner_text("#stopCard")
    p.click("#stopCard button:text-is('Read it again')")
    assert p.is_visible("#lesson details.check summary") and p.is_hidden("#lesson details.check > div")
    fits(p)
    print("Restart, a branch and the phone layout passed")


with ThreadPoolExecutor(3) as pool:
    online = pool.submit(session, partial(study, n=0))
    offline = pool.submit(session, partial(study, n=1, other=online))
    rest = [pool.submit(session, work) for work in (travel, passages, growth)]
    first, remote, storage = offline.result()
    session(partial(restart, first=first, remote=remote), storage=storage)
    for job in rest:
        job.result()
