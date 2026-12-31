"""Syncing with Any: the hint, a new account and its recovery words, courses that come along, stopping and starting again."""
import english
from saves import NEWS
import shutil
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{server.server_port}/"
WORDS = "abandon ability able about above absent absorb abstract absurd abuse access accident"
# The desktop app with an Any that keeps what it gets, also after a restart.
APP = """(()=>{
  const any = JSON.parse(sessionStorage.any || 'null') || SETUP, save = () => (sessionStorage.any = JSON.stringify(any));
  window.any = any; window.PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const identity = {
    bundled: () => any.bundled, custody: () => any.own ? 'keyring' : 'none', 'linked-custody': () => any.linked ? 'keyring' : 'none',
    exists: () => !!any.own, 'linked-exists': () => !!any.linked, start: () => 21000, 'linked-start': () => 21000,
    init: () => { any.own = any.unstored = true; return 'WORDS' }, unstored: () => any.unstored ? 'WORDS' : null, stored: () => { any.unstored = false; return null },
  };
  const workspace = {
    connect: () => ({ account: 'me', network: 'net', spaces: any.spaces }),
    create: ({ name }) => { any.spaces.push({ id: 'new', name, role: 'owner' }); return { id: 'new', name } },
    // Another device has news when its save counts something that this one does not contain.
    resume: ({ space, saves }) => { if (any.offline) throw 'Cannot reach Any on port 21000.'; return NEWS(any.rows[space], { saves }) },
    checkpoint: ({ space, note, progress, version }) => {
      const row = any.rows[space];
      if ((row?.note ? row.version : null) !== version) throw 'Changed elsewhere';
      any.rows[space] = { version: note === row?.note ? row.version : 'v' + ++any.clock, note, progress: { ...progress, missed: !!progress.missed } };
      return { version: note ? any.rows[space].version : null } },
    attach: ({ space, png }) => { const id = 'pic' + ++any.clock; any.files[id] = png; return `any://f/${space}/${id}` },
    image: ({ file }) => { if (!any.files[file]) throw 'Missing'; return 'data:image/png;base64,' + any.files[file] },
    migrateOutline: () => 0,
    // How far the network is. An older Any does not know this question.
    status: () => { if (!any.reach) throw 'Not found'; return any.reach },
  };
  window.__TAURI__ = { core: { Channel: class {}, invoke: async (cmd, data) => {
    // Any reports changes until it is closed. An older one cannot do that.
    if (cmd === 'watch') { (window.watched ??= []).push(data.request.space); if (any.deaf) throw 'No';
      window.told = () => data.onEvent.onmessage(null); told(); return new Promise((end) => (window.closeAny = end)) }
    const run = cmd === 'identity' ? identity[data.action] : cmd === 'workspace' ? workspace[data.request.op] : null;
    if (!run) return null;
    const answer = JSON.parse(JSON.stringify(run(data.request) ?? null)); save(); return answer } } };
})()"""
EMPTY = "{bundled:true,own:false,linked:false,spaces:[],rows:{},files:{},clock:0}"


def session(work, setup=EMPTY, width=390, language=None, device=""):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        context = browser.new_context(reduced_motion="reduce", viewport={"width": width, "height": 800})
        context.grant_permissions(["clipboard-read", "clipboard-write"], origin=URL)
        p = context.new_page()
        p.set_default_timeout(20000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.add_init_script(APP.replace("NEWS", NEWS).replace("SETUP", setup).replace("WORDS", WORDS))
        p.add_init_script(device)
        if language:
            p.add_init_script(f"localStorage.setItem('lemmahop-language', '{language}')")
        p.goto(URL)
        work(p)
        assert not errors, errors
        browser.close()


HINT = ".updateLine:has-text('only on this device')"


def finish(p, *lessons):
    """Lessons the learner has done, without going through each of them here."""
    p.evaluate("""ids => { if (!Courses.get('learning')) Courses.open('learning'); Courses.update('learning', c => ({...c, done: [...new Set([...c.done, ...ids])]})); App.go('today') }""", list(lessons))


def fits(p):
    p.wait_for_timeout(30)
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth && document.querySelector('#library').scrollWidth <= document.querySelector('#library').clientWidth")


def saved(p):
    p.wait_for_function("document.querySelector('#sync').textContent.startsWith('Saved in Any')")


def open_sync(p):
    p.click("#gear")
    p.click("#openAccount")
    p.wait_for_selector("#accounts .way")


def newcomer(p):
    """From the first lessons to an account of their own, and back."""
    # Nobody is asked for an account at the start, or for what is still little.
    p.wait_for_selector("#today button")
    finish(p, "l1", "l2")
    p.wait_for_timeout(100)
    assert p.locator(HINT).count() == 0
    finish(p, "l3")
    p.wait_for_selector(HINT)
    fits(p)
    p.click(HINT + " button:text-is('Later')")
    assert p.locator(HINT).count() == 0
    finish(p, "l4")
    p.reload()
    p.wait_for_selector("#today button")
    p.wait_for_timeout(100)
    assert p.locator(HINT).count() == 0
    # Much more to lose. Now it asks once more.
    finish(p, *[f"l{i}" for i in range(5, 13)])
    p.wait_for_selector(HINT)
    # Everything a learner can have on this device.
    p.evaluate("""async () => {
      const file = await new Promise((ok) => { const r = indexedDB.open('lemmahop-media', 1); r.onupgradeneeded = () => r.result.createObjectStore('pictures');
        r.onsuccess = () => { const t = r.result.transaction('pictures', 'readwrite'); t.objectStore('pictures').put('data:image/png;base64,' + PNG, '1-2-3-4'); t.oncomplete = () => { r.result.close(); ok() } } });
      const area = document.querySelector('#notes textarea'); area.value = 'My note ![Field notes](local://1-2-3-4)'; area.dispatchEvent(new Event('input', { bubbles: true }));
      localStorage.setItem('lemmahop-place:iris-v1:learning:l1', '{"at":3}');
      localStorage.setItem('lemmahop-code:iris-v1:learning', 'print(1)') }""")
    p.click(HINT + " button:text-is('Keep them safe')")
    p.wait_for_selector("#library[open] #own")
    fits(p)
    p.click("#own")
    p.wait_for_selector("#phrase li")
    assert p.locator("#phrase li").all_inner_texts() == WORDS.split()
    assert "12 words" in p.inner_text("#whyWords")
    fits(p)
    p.click("#copyWords")
    p.wait_for_selector("#copyWords:has-text('Copied')")
    assert p.evaluate("navigator.clipboard.readText()") == WORDS
    # Closed too early. Nothing is connected, and the words can be seen again.
    p.click("#leave")
    p.wait_for_function("!document.querySelector('#phrase li')")
    p.reload()
    p.wait_for_selector(HINT)
    open_sync(p)
    p.click("#own")
    p.wait_for_selector("#phrase li")
    p.click("#stored")
    p.wait_for_selector("#asked input")
    assert p.locator("#phrase li").count() == 0
    fits(p)
    asked = [int(t.split()[1]) for t in p.locator("#asked label").all_inner_texts()]
    assert len(set(asked)) == 3 and asked == sorted(asked)
    assert p.evaluate("document.activeElement === document.querySelector('#asked input')")
    boxes = p.locator("#asked input")
    for i, n in enumerate(asked):
        boxes.nth(i).fill(WORDS.split()[n - 1] if i != 1 else "zebra")
    p.click("#confirm")
    p.wait_for_selector(f"#library output:has-text('Word {asked[1]} is a different one')")
    assert p.evaluate("any.unstored") and boxes.nth(0).input_value() == WORDS.split()[asked[0] - 1]
    # Upper case and spaces are no mistake.
    boxes.nth(1).fill(" " + WORDS.split()[asked[1] - 1].upper() + " ")
    p.keyboard.press("Enter")
    p.wait_for_selector("#library", state="hidden")
    saved(p)
    p.wait_for_function("localStorage.getItem('iris-v1') === null")
    assert p.evaluate("any.spaces.map(s => s.name).join()") == "Lemmahop"
    row = p.evaluate("any.rows.new")
    assert len([c for c in row["progress"]["courses"] if c["id"] == "learning"][0]["done"]) == 12
    # Only they are in this space, so the note came along with its picture.
    assert "My note" in row["note"] and "local://" not in row["note"] and "any://f/new/pic" in row["note"]
    assert p.locator("#today .courseCard").count() >= 1 and p.locator(HINT).count() == 0
    place = "'iris-v2:[\"net\",\"me\",\"new\"]'"
    assert p.evaluate(f"localStorage.getItem('lemmahop-place:' + {place} + ':learning:l1')") == '{"at":3}'
    assert p.evaluate(f"localStorage.getItem('lemmahop-code:' + {place} + ':learning')") == "print(1)"
    assert not p.evaluate("JSON.stringify(localStorage).includes('accident')")
    print("The hint, the recovery words and courses that come along passed")

    # Stopping takes everything back, and says so before.
    open_sync(p)
    assert "stay on this device" in p.inner_text("#accounts")
    assert p.locator("#accounts button").all_inner_texts() == ["Another space", "Stop syncing"]
    p.click("#later")
    p.wait_for_selector("#library", state="hidden")
    p.wait_for_function("document.querySelector('#sync').textContent.startsWith('Saved on this device')")
    assert len(p.evaluate("state.courses.find(c => c.id === 'learning').done")) == 12
    assert p.evaluate("localStorage.getItem('lemmahop-place:iris-v1:learning:l1')") == '{"at":3}'
    p.wait_for_function("document.querySelector('#pictures img')?.src.startsWith('data:image/png')")
    assert p.locator(HINT).count() == 0
    # They go on, and start again. Nothing asks about notes that are there already.
    finish(p, "alone")
    p.reload()
    p.wait_for_selector("#today button")
    open_sync(p)
    p.click("#own")
    p.wait_for_selector("#spaces button.primary")
    assert p.inner_text("#bringRow") == "Take my course and my progress along"
    p.click("#spaces button")
    p.wait_for_selector("#library", state="hidden")
    saved(p)
    p.wait_for_function("localStorage.getItem('iris-v1') === null")
    assert "alone" in p.evaluate("any.rows.new.progress.courses.find(c => c.id === 'learning').done")
    assert p.evaluate("any.rows.new.note").count("My note") == 1
    print("Stopping and starting again passed")


SHARED = """{bundled:true,own:false,linked:true,spaces:[{id:'g',name:'Study group',role:'writer'},{id:'l',name:'Lemmahop',role:'owner'}],files:{},clock:0,
  rows:{g:{version:'g0',note:'From the group',progress:{saves:{other:1},step:0,score:0,k:1,missed:false,reviews:[],courses:[{id:'chance',name:'Chance',done:['x'],pages:[]}]}}}}"""


def group(p):
    """An account that exists, a space with others in it, and Any is not there at first."""
    finish(p, "l1", "l2", "l3")
    p.evaluate("""() => { const area = document.querySelector('#notes textarea'); area.value = 'Private thought'; area.dispatchEvent(new Event('input', { bubbles: true })) }""")
    open_sync(p)
    p.click("#signIn")
    p.wait_for_selector("#spaces button")
    # Their own space from another computer comes first.
    assert p.locator("#spaces h3").all_inner_texts() == ["Lemmahop", "Study group"]
    assert p.locator("#library .primary:visible").count() == 1
    fits(p)
    p.evaluate("any.offline = true")
    p.click("#spaces .way:has-text('Study group') button")
    p.wait_for_selector("dialog[open]:has-text('Everyone in “Study group” can then read them')")
    p.click("button:text-is('Leave them here')")
    p.wait_for_function("document.querySelector('#sync').textContent.startsWith('Not synced')")
    # Not saved yet, so this device keeps it, also after a restart.
    assert "l3" in p.evaluate("localStorage.getItem('iris-v1')")
    p.reload()
    p.wait_for_function("document.querySelector('#sync').textContent.startsWith('Not synced')")
    p.evaluate("any.offline = false; Progress.retry()")
    saved(p)
    p.wait_for_function("!localStorage.getItem('iris-v1').includes('l3')")
    row = p.evaluate("any.rows.g")
    assert sorted(c["id"] for c in row["progress"]["courses"]) == ["chance", "learning"]
    assert row["note"] == "From the group" and p.input_value("#notes textarea") == "From the group"
    assert "Private thought" in p.evaluate("localStorage.getItem('iris-v1')")
    # Something is left from an earlier version of the app. The dialog offers to take it along.
    p.evaluate("""() => localStorage.setItem('iris-v1', JSON.stringify({ step: 0, score: 0, k: 1, missed: false, note: '', reviews: [], courses: [{ id: 'old', name: 'Old', done: ['o'], pages: [] }] }))""")
    open_sync(p)
    p.wait_for_selector("#accounts:has-text('1 course is only on this device')")
    fits(p)
    p.click("#bringRest")
    p.wait_for_function("any.rows.g.progress.courses.some(c => c.id === 'old')")
    p.wait_for_function("localStorage.getItem('iris-v1') === null")
    open_sync(p)
    assert "only on this device" not in p.inner_text("#accounts")
    print("A shared space, notes that stay private and a missing connection passed")


def status(p):
    """Where the courses are: on their way, safe, offline, or in trouble. In German, because a warning once hung on English words."""
    cloud = lambda stage: p.wait_for_selector(f"#syncState[data-stage={stage}]")
    assert p.is_hidden("#syncState")
    finish(p, "l1")
    p.click("#gear")
    p.click("#openAccount")
    p.click("#signIn")
    p.click("#spaces .way button")
    cloud("sending")
    assert p.get_attribute("#syncState", "title") == "Hier gespeichert und unterwegs zu deinen anderen Geräten"
    # It arrives without anything else happening.
    p.evaluate("any.reach = 'synced'")
    cloud("synced")
    p.click("#syncState")
    p.wait_for_selector("#library .syncLine:has-text('Alles ist synchronisiert')")
    fits(p)
    # The dialog stays up to date.
    p.evaluate("any.reach = 'offline'; Progress.retry()")
    p.wait_for_selector("#library .syncLine:has-text('Du bist offline')")
    assert "Zuletzt synchronisiert heute um" in p.inner_text("#library .syncLine small")
    p.evaluate("any.offline = true; Progress.retry()")
    p.wait_for_selector("#library .syncLine[data-stage=failed]")
    p.click("#leave")
    assert p.get_attribute("#gear", "data-sync") == "warning" and p.is_visible("#syncState")
    p.click("#syncState")
    p.evaluate("any.offline = false; any.reach = 'synced'")
    p.click("#syncAgain")
    p.wait_for_selector("#library .syncLine[data-stage=synced]")
    assert p.locator("#syncAgain").count() == 0
    p.click("#leave")
    p.set_viewport_size({"width": 390, "height": 800})
    assert p.is_hidden("#syncState")
    p.evaluate("any.offline = true; Progress.retry()")
    p.wait_for_selector("#syncState", state="visible")
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
    # What the network does not take is trouble as well.
    p.evaluate("any.offline = false; any.reach = 'error'; Progress.retry()")
    p.wait_for_function("document.querySelector('#sync').textContent.includes('neuere Version von Any')")
    # Any may ask for a plan. Then nothing is on its way, whatever the learner waits for.
    p.evaluate("any.reach = 'plan_required'; Progress.retry()")
    p.wait_for_selector("#syncState[data-stage=plan]")
    assert "Sync-Tarif" in p.get_attribute("#syncState", "title")
    assert p.get_attribute("#gear", "data-sync") == "warning"
    p.evaluate("any.reach = 'synced'; Progress.retry()")
    p.wait_for_selector("#syncState[data-stage=synced]", state="hidden")
    assert p.get_attribute("#gear", "data-sync") == "ready"
    print("The sync status passed")


def live(p):
    """What another device saves is here at once, not only with the look every 20 seconds."""
    p.evaluate("""() => { localStorage.setItem('lemmahop-connection-v1', JSON.stringify({account:'me',network:'net',port:21000,managed:true,linked:true,space:'l',name:'Lemmahop'})); }""")
    p.reload()
    saved(p)
    p.wait_for_function("window.told && watched.join() === 'l'")
    finish(p, "l1")
    saved(p)
    other = """(id) => { const row = structuredClone(any.rows.l), c = row.progress.courses.find((c) => c.id === 'learning');
      c.done.push(id); row.progress.saves = { ...row.progress.saves, other: (row.progress.saves?.other || 0) + 1 };
      any.rows.l = { ...row, version: 'v' + ++any.clock } }"""
    has = "(id) => Courses.get('learning').done.includes(id)"
    p.wait_for_timeout(700)
    p.evaluate(other, "l2")
    p.wait_for_timeout(300)
    assert not p.evaluate(has, "l2"), "Without a message this test would show nothing"
    p.evaluate("told()")
    p.wait_for_function(has, arg="l2", timeout=2000)
    # One that arrives while this device is reading is not lost.
    p.evaluate("([other, id]) => { told(); eval(other)(id); told() }", [other, "l3"])
    p.wait_for_function(has, arg="l3", timeout=2000)
    assert p.evaluate("['l1', 'l2', 'l3'].every((id) => Courses.get('learning').done.includes(id))")
    # Any was closed. The page listens again by itself and looks what it has missed.
    p.evaluate(other, "l4")
    p.evaluate("closeAny()")
    p.wait_for_function("watched.length === 2", timeout=6000)
    p.wait_for_function(has, arg="l4", timeout=2000)


def windows(p):
    """Without the built-in Any there is no hint, and the dialog says what is needed."""
    finish(p, "l1", "l2", "l3")
    p.wait_for_timeout(200)
    assert p.locator(HINT).count() == 0
    open_sync(p)
    assert "needs the app Any Desktop" in p.inner_text("#accountHint")
    assert p.is_visible("#discover") and p.is_hidden("#own")
    print("A computer without the built-in Any passed")


def ipad(p):
    """An iPad has the built-in Any and no other app to connect to. It says that it is a Mac, but with a touch screen."""
    finish(p, "l1")
    open_sync(p)
    # A step that fails says so here.
    assert not p.inner_text("#library [role=status]")
    p.click(".moreWays summary")
    assert p.locator("#external").count() == 0 and "Any Desktop" not in p.inner_text("#library")
    fits(p)
    p.click("#own")
    p.wait_for_selector("#phrase li")
    p.click("#leave")
    p.evaluate("Object.assign(any, { linked: true, spaces: [{ id: 'g', name: 'Lemmahop', role: 'owner' }] })")
    open_sync(p)
    p.click("#signIn")
    p.click("#spaces .way button")
    saved(p)
    open_sync(p)
    assert "In use" in p.inner_text("#accounts")
    print("An iPad passed")


IPAD = """Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 });
Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)' });"""

with ThreadPoolExecutor(5) as pool:
    jobs = [
        pool.submit(session, newcomer),
        pool.submit(session, group, SHARED, 1000),
        pool.submit(session, live, SHARED),
        pool.submit(session, status, SHARED.replace("clock:0", "clock:0,reach:'syncing'"), 1000, "de"),
        pool.submit(session, windows, EMPTY.replace("bundled:true", "bundled:false")),
        pool.submit(session, ipad, EMPTY, 1024, None, IPAD),
    ]
    for job in jobs:
        job.result()
