"""Simulate train outages against the built UI. No external tutor or Any account."""
import english
from saves import NEWS
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
import json
import shutil
import time
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{server.server_port}/"
CORS = {"access-control-allow-origin": "*", "access-control-allow-headers": "*"}


def open_page(pw, setup=None):
    ctx = pw.chromium.launch(executable_path=shutil.which("chromium")).new_context(reduced_motion="reduce", viewport={"width": 1100, "height": 900})
    if setup:
        setup(ctx)
    p = ctx.new_page()
    p.set_default_timeout(30000)
    p.errors = []
    p.on("pageerror", lambda e: p.errors.append(str(e)))
    p.goto(url)
    return ctx, p


def settings(p, act):
    p.click("#gear")
    p.click("#tutorSettings")
    act()
    p.click("#applySettings")
    p.wait_for_function("!document.querySelector('#studio').open")


def reply(route, answer):
    route.fulfill(json={"choices": [{"message": {"content": answer if isinstance(answer, str) else json.dumps(answer)}}]}, headers=CORS)


# --- questions while offline -------------------------------------------------------------

# Two jobs an earlier version left behind: a finished draft and one that waits for a tutor.
OLD_JOBS = [
    {"id": "old-ready", "type": "course", "scope": "iris-v1", "title": "Course · Alpha", "created": 1, "ready": True, "draft": {"paths": [{"name": "Alpha1"}]}, "answers": [1, 2]},
    {"id": "old-open", "type": "course", "scope": "iris-v1", "title": "Course · Beta", "created": 2, "destination": "[]", "input": {"goal": "Beta"}, "attempts": 1, "next": 5},
]
DATABASE = """(rows)=>new Promise((resolve,reject)=>{
  const open=indexedDB.open('lemmahop-outbox',1);
  open.onupgradeneeded=()=>open.result.createObjectStore('work',{keyPath:'id'}).createIndex('scope','scope');
  open.onerror=()=>reject(open.error);
  open.onsuccess=()=>{
    const db=open.result, tx=db.transaction('work','readwrite'), s=tx.objectStore('work');
    for(const r of rows||[]) s.put(r);
    const all=s.getAll();
    tx.oncomplete=()=>{db.close();resolve(all.result)};
  };
})"""


def questions():
    requests, state = [], {"offline": False}
    statuses = ["drop", 503, 200, 401]

    def respond(route):
        if route.request.method == "OPTIONS":
            return route.fulfill(status=204, headers=CORS)
        if state["offline"] and "openrouter" in route.request.url:
            return route.abort("internetdisconnected")
        requests.append(route.request)
        code = statuses.pop(0) if statuses else 200
        if code == "drop":
            route.abort("connectionreset")
        elif code != 200:
            route.fulfill(status=code, json={}, headers=CORS)
        else:
            reply(route, "Train answer")

    def setup(ctx):
        ctx.route("https://openrouter.ai/**", respond)
        ctx.route("http://127.0.0.1:11434/**", respond)

    def offline(value):
        state["offline"] = value
        ctx.set_offline(value)
        p.wait_for_function("v=>navigator.onLine!==v", arg=value)

    def old_jobs():
        return sorted((r for r in p.evaluate(DATABASE) if r["type"] == "course"), key=lambda r: r["created"])

    with sync_playwright() as pw:
        ctx, p = open_page(pw, setup)
        p.evaluate(DATABASE, OLD_JOBS)
        p.reload()
        p.wait_for_selector("#today .courseCard")
        assert p.evaluate("courseTutor.sender()('recover')") == "Train answer"
        assert len(requests) == 3
        assert "401" in p.evaluate("courseTutor.sender()('auth').catch(String)")
        assert len(requests) == 4
        print("Dropped socket and HTTP 503 retried, HTTP 401 stopped", flush=True)

        settings(p, lambda: p.fill("#tutorKey", "secret-test"))
        offline(True)
        # One question goes through Pip, as a learner on a train would ask it.
        p.click("#today .hero .primary")
        p.click("#askPip")
        p.get_by_label("Your question").fill("Question 0")
        p.keyboard.press("Enter")
        p.wait_for_selector('#talk .notice:has-text("No connection to OpenRouter.")')
        p.get_by_role("button", name="Answer me later").click()
        p.wait_for_selector('#talk:has-text("Saved work")')
        for n in (1, 2):
            assert p.evaluate("n=>Travel.question('Question '+n,'read '+n)", n) is None
        assert len(requests) == 4
        p.wait_for_function("outbox.textContent.includes('3 pending')")
        p.evaluate("useFallback.checked=true;localModel.value='local-test'")
        # The OS reports offline. A model on this computer still answers, without the cloud key.
        assert p.evaluate("courseTutor.sender()('local answer')") == "Train answer"
        assert requests[-1].url.startswith("http://127.0.0.1:11434/")
        assert "authorization" not in requests[-1].headers
        p.evaluate("useFallback.checked=false")
        offline(False)
        p.wait_for_function("outbox.textContent.includes('3 ready')")
        assert "secret-test" in requests[-1].headers["authorization"]
        p.keyboard.press("Escape")
        p.click("#outbox")
        assert "Train answer" not in p.inner_text("#delivery")
        assert "Course ·" not in p.inner_text("#delivery")
        for left in (2, 1, 0):
            p.locator('#delivery section button:text-is("Read answer")').first.click()
            assert "Train answer" in p.inner_text("#answerReader")
            p.keyboard.press("Escape")
            p.locator('#delivery section button:text-is("Dismiss")').first.click()
            p.wait_for_function("n=>delivery.querySelectorAll('section').length===n", arg=left)
        p.click("#delivery > button")
        print("Three offline questions delivered and credential-free loopback fallback verified", flush=True)

        # Pending text must never transfer to a different account. Cancel before reconnect.
        offline(True)
        assert p.evaluate("Travel.question('Private question','private')") is None
        count = len(requests)
        p.evaluate("Progress.connect({account:'other',network:'test',space:'demo'},async()=>null)")
        p.wait_for_function("!outbox.textContent.includes('pending')")
        offline(False)
        p.wait_for_timeout(300)
        assert len(requests) == count
        offline(True)
        p.evaluate("Progress.connect(null)")
        p.wait_for_function("outbox.textContent.includes('1 pending')")
        p.click("#outbox")
        p.click("#delivery button:text-is('Cancel')")
        p.wait_for_function("!delivery.querySelector('section')")
        p.click("#delivery > button")
        offline(False)
        p.wait_for_timeout(300)
        assert len(requests) == count
        # A waiting question also survives a restart.
        offline(True)
        assert p.evaluate("Travel.question('After the tunnel','later')") is None
        offline(False)
        p.wait_for_function("outbox.textContent.includes('1 ready')")
        p.reload()
        p.wait_for_function("outbox.textContent.includes('1 ready')")
        print("Workspace isolation, cancellation and restart verified", flush=True)

        # Course jobs of earlier versions are neither shown, run nor changed.
        assert old_jobs() == OLD_JOBS, old_jobs()
        assert not [r for r in requests if "Beta" in (r.post_data or "")]
        assert not p.errors, p.errors
        ctx.browser.close()
    print("Course jobs of earlier versions stayed in place untouched", flush=True)


# --- planning and writing through outages --------------------------------------------------

def lesson(name):
    return {"concept": name, "aliases": [], "refresher": {"term": name, "meaning": "An idea"}, "cue": "A coin", "cards": [], "steps": [
        {"type": "text", "text": f"Someone tosses a coin. This is {name}."},
        {"type": "check", "kind": "choice", "prompt": "What is tossed?", "correct": 0, "why": "It is a coin.", "options": [{"text": "A coin"}, {"text": "A die", "why": "Nobody has a die."}]},
        {"type": "text", "text": "It lands once."},
        {"type": "check", "kind": "number", "prompt": "How often does it land?", "answer": 1, "why": "Just once."},
        {"type": "check", "kind": "explain", "prompt": f"Explain {name}.", "answer": "A coin lands.", "points": ["A coin lands"]}]}


def writing():
    calls, held = [], []
    state = {"offline": False, "hold": True, "broken": 1}

    def respond(route):
        if route.request.method == "OPTIONS":
            return route.fulfill(status=204, headers=CORS)
        if state["offline"]:
            return route.abort("internetdisconnected")
        system, text = [m["content"] for m in route.request.post_data_json["messages"]]
        data = json.JSONDecoder().raw_decode(text, text.index("\n{") + 1)[0]
        kind = next(k for k, start in {"plan": "You plan courses", "write": "You write lessons", "solve": "You test a lesson", "draw": "You draw small", "read": "You read a part"}.items() if system.startswith(start))
        name = data["lesson"]["name"] if kind == "write" else ""
        calls.append((kind, name, text, data))
        if kind == "read":
            # The first reply is broken once. It must be asked for again, not lost.
            if state["broken"]:
                state["broken"] -= 1
                return reply(route, "broken JSON")
            return reply(route, {"ideas": [{"name": s["text"].split()[0], "content": "An idea", "from": [s["n"]]} for s in data["passages"]]})
        if kind == "plan":
            if "Broken" in data["goal"]:
                return reply(route, {"paths": []})
            label = next((x for x in ("Alpha", "Beta") if x in data["goal"]), "Semester")
            numbers = [n for x in data.get("passages", []) for n in x.get("from", [])]
            return reply(route, {"name": label, "about": label + " in practice.", "gaps": "", "paths": [{"name": label + " path", "intro": "Making decisions", "biome": "autumn",
                "lessons": [{"name": label + str(n), "can": "decide", "needs": [], "from": numbers[-3:]} for n in (1, 2, 3)]}]})
        if kind == "write":
            if state["hold"]:
                return held.append((name, route))
            return reply(route, lesson(name))
        if kind == "solve":
            right = {"choice": "A coin", "number": "1", "explain": "It lands."}
            return reply(route, {"errors": [], "checks": [{"step": s["step"], "answer": right[s["kind"]], "doubt": ""} for s in data["steps"] if s["type"] == "check"]})
        reply(route, {"pictures": [{"cue": "A coin", "layers": [["oval", "sun", 50, 50, 60, 60], ["oval", "cream", 50, 50, 40, 40], ["star", "ink", 50, 50, 20]]}]})

    def setup(ctx):
        ctx.route("https://openrouter.ai/**", respond)
        # The page itself stays reachable while the device reports offline.
        ctx.add_init_script("Object.defineProperty(navigator,'onLine',{get:()=>!sessionStorage.simulateOffline})")

    def offline(value):
        state["offline"] = value
        p.evaluate("v=>{if(v)sessionStorage.simulateOffline='yes';else delete sessionStorage.simulateOffline;dispatchEvent(new Event(v?'offline':'online'))}", value)

    def wait(ready, what):
        for _ in range(160):
            if ready():
                return
            p.wait_for_timeout(50)
        raise AssertionError(what)

    def written(name):
        return len([c for c in calls if c[0] == "write" and c[1] == name])

    def forward(selector):
        for _ in range(20):
            if p.locator(selector).count():
                return
            p.click("#deck .primary")
        raise AssertionError("Never reached " + selector)

    def plan(goal):
        p.evaluate("App.go('today')")
        p.locator(".askBox textarea").fill(goal)
        p.get_by_role("button", name="Plan a course").click()
        p.get_by_role("button", name="Plan my course").click()

    lessons = "name=>{const c=Courses.all().find(c=>c.name===name);return c?Courses.lessons(c).map(t=>t.name):[]}"
    key = lambda: p.fill("#tutorKey", "secret-test")
    with sync_playwright() as pw:
        ctx, p = open_page(pw, setup)
        settings(p, key)
        # Without a connection the goal stays in the form.
        offline(True)
        plan("Alpha decisions")
        p.wait_for_selector('#create:has-text("No connection to OpenRouter.")')
        assert p.input_value("#goalText") == "Alpha decisions" and not calls
        offline(False)
        # An unusable plan is asked for twice, then the learner hears about it and keeps the goal.
        plan("Broken decisions")
        p.wait_for_selector('#create:has-text("not usable")')
        assert p.input_value("#goalText") == "Broken decisions" and len(calls) == 2
        assert "at least one path" in calls[1][2]
        calls.clear()
        print("Offline and unusable plans are explained and lose nothing", flush=True)

        # Two courses are written at the same time and stay apart.
        for goal in ("Alpha", "Beta"):
            plan(goal)
            p.get_by_role("button", name="Start learning").click()
            p.wait_for_selector("#lesson:not([hidden]) .soon")
        wait(lambda: {"Alpha1"} < {n for n, _ in held}, "Two lessons in flight")
        assert len(held) == 2, "Two requests at once are the limit"
        state["hold"] = False
        for name, route in held:
            reply(route, lesson(name))
        for name in ("Alpha", "Beta"):
            p.wait_for_function("name=>(" + lessons + ")(name).length===2", arg=name)
            assert p.evaluate(lessons, name) == [name + "1", name + "2"]
        assert all(written(n) == 1 for n in ("Alpha1", "Alpha2", "Beta1", "Beta2"))
        # Learn one lesson, then lose the connection. The learned one stays, the next one waits.
        p.evaluate("App.go('today')")
        offline(True)
        p.locator(".courseCard .open").filter(has_text="Alpha").click()
        p.wait_for_selector("#stopCard h2:text-is('Alpha1')")
        p.click("#stopCard .primary")
        forward("#lesson .option")
        p.get_by_role("button", name="A coin").click()
        for answer in ("1", "A coin lands"):
            field = '#lesson [aria-label="Your answer"]:not([disabled])'
            forward(field)
            p.fill(field, answer)
            p.click("#deck .primary")
        p.wait_for_selector("#lesson .grades button")
        p.locator("#lesson .grades button").nth(2).click()
        p.wait_for_function("Courses.all().find(c=>c.name==='Alpha').done.length===1")
        p.reload()
        p.wait_for_function("outbox.textContent.includes('Offline')")
        settings(p, key)
        p.wait_for_timeout(700)
        assert not written("Alpha3"), "Nothing is sent while offline"
        p.locator(".courseCard .open").filter(has_text="Alpha").click()
        assert "1 of 3 lessons" in p.inner_text("#where")
        p.get_by_role("button", name="Contents").click()
        p.locator("#sidePanel .lessonRow").filter(has_text="Alpha1").click()
        p.wait_for_selector('#stopCard .chip:has-text("Learned")')
        offline(False)
        p.wait_for_function("name=>(" + lessons + ")(name).length===3", arg="Alpha")
        assert [written("Alpha" + n) for n in "123"] == [1, 1, 1] and p.evaluate("Courses.current().done.length") == 1
        print("Two courses written side by side, waiting lessons follow after the outage", flush=True)

        # A whole semester is read in parts. A broken reply is repeated and every source arrives.
        p.click("#gear")
        p.click("#tutorSettings")
        p.click("#promptHistory")
        assert not p.is_checked("#recordLog")
        assert not p.locator("#requestsList button").count()
        p.check("#recordLog")
        p.click("#closeLog")
        p.click("#applySettings")
        p.wait_for_function("!document.querySelector('#studio').open")
        calls.clear()
        p.evaluate("App.go('create',{})")
        with p.expect_file_chooser() as chooser:
            p.get_by_role("button", name="Files PDF, notes, captions, notebooks").click()
        chooser.value.set_files([{"name": f"Lecture{i}.txt", "mimeType": "text/plain", "buffer": (f"Topic{i:03} " + "words about it. " * 190).encode()} for i in range(1, 96)])
        p.wait_for_function("document.querySelector('#create .files').textContent.includes('and 83 more') && !document.querySelector('#create .files').textContent.includes('reading…')")
        p.get_by_role("button", name="Plan my course").click()
        p.wait_for_selector("#outline .stick .primary")
        parts = [c for c in calls if c[0] == "read"]
        ideas = {x["name"] for x in [c for c in calls if c[0] == "plan"][0][3]["passages"]}
        assert {f"Topic{i:03}" for i in range(1, 96)} <= ideas, "Every source reaches the plan"
        assert len([c for c in parts if "previous reply had these problems" in c[2]]) == 1 and 3 <= len(parts) <= 6, len(parts)
        p.click("#gear")
        p.click("#tutorSettings")
        p.click("#promptHistory")
        assert p.locator("#requestsList button").count() >= len(parts) + 1
        p.fill("#tutorLog input[type=search]", "broken JSON")
        assert p.locator("#requestsList button").count() == 1
        assert "broken JSON" in p.inner_text("#tutorLog pre:last-child")
        assert "secret-test" not in p.inner_text("#tutorLog")
        p.check("#issuesOnly")
        assert p.locator("#requestsList button").count() == 1
        p.click("#clearLog")
        assert not p.locator("#requestsList button").count()
        p.uncheck("#recordLog")
        p.click("#closeLog")
        p.click("#applySettings")
        p.wait_for_function("!document.querySelector('#studio').open")
        print("95 sources read in parts, broken reply repeated, request history passed", flush=True)

        for cap in (1, 3):
            settings(p, lambda: p.select_option("#tutorLimit", str(cap)))
            peak = p.evaluate("""async()=>{
              const real=voiceIO.send;
              let busy=0,peak=0;
              try{
                voiceIO.send=async()=>{
                  peak=Math.max(peak,++busy);
                  await new Promise(r=>setTimeout(r,40)); busy--;return "ok";
                };
                await Promise.all(Array.from({length:6},()=>courseTutor.sender()("example")));
                return peak;
              }finally{voiceIO.send=real}
            }""")
            assert peak == cap, (peak, cap)
        assert not p.errors, p.errors
        ctx.browser.close()
    print("The limit for parallel requests holds", flush=True)


# --- saving to Any ----------------------------------------------------------------------------

def saving():
    with sync_playwright() as pw:
        ctx, p = open_page(pw)
        p.evaluate("""()=>{
          window.fail=true;window.uploads=0;const NEWS=""" + NEWS + """;
          Progress.connect({network:'mock',account:'me',space:'s',name:'Train'},async(op,data)=>{
            if(op==='resume')return NEWS(window.remote,data);
            if(op==='checkpoint'){
              if(window.fail)throw Error('Cannot reach Any');
              window.remote={...data,version:crypto.randomUUID()};
              return {version:data.note?window.remote.version:null};
            }
            if(op==='attach'){
              if(window.fail)throw Error('Cannot reach Any');
              uploads++;return 'any://f/s/img';
            }
            if(op==='image')return '';
            throw Error(op);
          });
        }""")
        p.click("#notesButton")
        p.fill("#notes textarea", "Remember this")
        png = p.evaluate("document.createElement('canvas').toDataURL().split(',')[1]")
        p.evaluate("""async png=>Progress.addPicture(await (await fetch('data:image/png;base64,'+png)).blob())""", png)
        p.wait_for_function("document.querySelector('#syncState').dataset.stage === 'failed' && outbox.textContent.includes('1 pending')")
        assert "Image queued" in p.inner_text("#imageError")
        p.evaluate("window.fail=false;dispatchEvent(new Event('online'))")
        p.wait_for_function("window.remote?.note.includes('any://f/s/img')")
        assert p.evaluate("remote.note.startsWith('Remember this') && uploads===1")
        p.wait_for_function("outbox.hidden")
        assert not p.errors, p.errors
        ctx.browser.close()
    print("Failed Any save and queued image recovered without losing text", flush=True)


start = time.time()
with ThreadPoolExecutor(3) as pool:
    for part in [pool.submit(questions), pool.submit(writing), pool.submit(saving)]:
        part.result()
print(f"Travel passed in {time.time() - start:.1f} s")
