"""A link may lead to a PDF, and Pip looks for the document a course should be built on."""
import english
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


def pdf(message):
    stream = f"BT /F1 12 Tf 60 700 Td ({message}) Tj ET"
    objects = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[4 0 R]/Count 1>>",
               "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
               "<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Resources<</Font<</F1 3 0 R>>>>/Contents 5 0 R>>",
               f"<</Length {len(stream)}>>\nstream\n{stream}\nendstream"]
    raw, offsets = b"%PDF-1.4\n", []
    for i, obj in enumerate(objects, 1):
        offsets.append(len(raw))
        raw += f"{i} 0 obj\n{obj}\nendobj\n".encode()
    pos = len(raw)
    raw += b"xref\n0 6\n0000000000 65535 f \n" + b"".join(f"{o:010} 00000 n \n".encode() for o in offsets)
    return raw + f"trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n{pos}\n%%EOF".encode()


def page(body, **head):
    return base64.b64encode(json.dumps({"kind": "html", "file": "", "host": "example.org", "charset": "", **head}).encode() + b"\n" + body).decode()


PLACES = {
    "https://example.org/rules/get?id=4": page(pdf("Every player places a worker or plays a card, never both in one turn."), kind="pdf", file="Rules_of%20play.pdf"),
    "https://example.org/old": page("<html><head><meta charset='iso-8859-1'><title>Zweite  Auflage</title></head><body><nav>Menu</nav><main><p>Grün schlägt Blau in jeder Runde des Spiels.</p><script>evil()</script></main></body></html>".encode("latin-1")),
    "https://example.org/empty": page(b"<html><body><div id=app></div></body></html>"),
}
TUTOR = """(places)=>{
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  window.calls=[];window.documents=[];
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    if(cmd==='fetch_link'){
      if(!places[data.link])throw 'There is nothing at this address.';
      return Uint8Array.from(atob(places[data.link]),x=>x.charCodeAt(0)).buffer}
    if(cmd!=='tutor')return null;
    const r=data.request;calls.push(r);
    if(r.system.startsWith('Somebody wants to learn'))return reply({documents});
    if(r.system.startsWith('You plan courses'))return reply({name:'The game',about:'About it.',paths:[{name:'Start',intro:'Why?',biome:'alpine',
      lessons:[{name:'A turn',can:'say what a turn is',needs:[],from:[1,99]},{name:'Good manners',can:'lose with a smile',needs:[],...(r.prompt.includes('Your previous reply')?{from:[1]}:{})}]}]});
    throw JSON.stringify({code:'failed',message:'Not today'})}}};
  const reply=value=>({answer:JSON.stringify(value),data:value,usage:{input:1,output:1}});
}"""
SHOTS = os.environ.get("SHOTS")

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    context = browser.new_context(reduced_motion="reduce", viewport={"width": 1100, "height": 900})
    p = context.new_page()
    p.set_default_timeout(20000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.add_init_script(f"if (window.origin !== 'null') ({TUTOR})({json.dumps(PLACES)})")
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    p.wait_for_function("window.App && App.view() === 'today'")

    def new(goal, documents=()):
        p.evaluate("([goal, list]) => { documents = list; calls.length = 0; App.go('create', { goal, ways: true }) }", [goal, list(documents)])
        p.wait_for_selector("#create:not([hidden]) #goalText")

    def sent(start):
        return [c for c in p.evaluate("calls") if c["system"].startswith(start)]

    # --- a link to a PDF, to an old page and to nothing
    new("The game")
    for link, name in (("example.org/rules/get?id=4", "Rules of play"), ("https://example.org/old", "Zweite Auflage")):
        p.click(".ways button:has-text('A link')")
        p.fill("[aria-label=Address]", link)
        p.click("button:text-is('Fetch')")
        p.wait_for_selector(f".file:has-text('{name}')")
    for link, problem in (("https://example.org/none", "There is nothing at this address."), ("https://example.org/empty", "There is no readable text on this page.")):
        p.click(".ways button:has-text('A link')")
        p.fill("[aria-label=Address]", link)
        p.click("button:text-is('Fetch')")
        p.wait_for_selector(f"[role=status]:has-text('{problem}')")
    p.click("text=Plan my course")
    p.wait_for_selector("text=Start learning")
    # Own material needs no search, and the lessons have to follow it.
    assert not sent("Somebody wants to learn")
    plan = sent("You plan courses")
    assert len(plan) == 2, "A lesson without a passage is sent back once"
    assert "never both in one turn" in plan[0]["prompt"] and "Grün schlägt Blau" in plan[0]["prompt"]
    assert "evil" not in plan[0]["prompt"] and "Menu" not in plan[0]["prompt"]
    assert "THIS COURSE FOLLOWS GIVEN MATERIAL" in plan[0]["system"] and not p.locator(".foundMaterial").count()

    # --- general knowledge needs no document
    new("Why is the sky blue?")
    p.click("text=Plan my course")
    p.wait_for_selector("#create:not([hidden]) .page:not([hidden]) button:text-is('Start learning')")
    assert len(sent("Somebody wants to learn")) == 1 and "passages" not in sent("You plan courses")[0]["prompt"]
    assert not p.locator(".foundMaterial").count()

    # --- the rules of a game do. What cannot be read is left out
    found = [{"url": "https://example.org/rules/get?id=4", "name": "Official rules"}, {"url": "https://example.org/none", "name": "Gone"}, {"url": "http://example.org/open", "name": "Not safe"}]
    new("Learn the game", found)
    p.click("text=Plan my course")
    box = p.locator(".foundMaterial")
    box.wait_for()
    assert "Official rules" in box.inner_text() and "example.org" in box.inner_text() and "Gone" not in box.inner_text()
    assert box.locator("a").get_attribute("href") == found[0]["url"]
    plan = sent("You plan courses")
    assert len(plan) == 1 and "THIS MATERIAL WAS FOUND" in plan[0]["system"] and "never both in one turn" in plan[0]["prompt"]
    if SHOTS:
        p.screenshot(path=f"{SHOTS}/found.png")
    # The course is built on it, and the PDF is kept for its figures.
    p.click("text=Start learning")
    p.wait_for_selector("#lesson:not([hidden])")
    course = p.evaluate("Courses.all().find((c) => c.name === 'The game')")
    source = course["pages"][0]
    assert source["name"] == "Official rules" and course["target"]["basis"] == "goal"
    assert p.evaluate("(id) => Material.original(id).then((x) => x.byteLength)", source["id"]) > 400
    text = json.dumps(course)
    assert f'"from": [["{source["id"]}", 0]]' in text, text

    # --- and whoever does not want it leaves it out
    new("Learn the game again", found)
    p.click("text=Plan my course")
    box.wait_for()
    p.click(".foundMaterial [aria-label='Leave out Official rules']")
    box.wait_for(state="detached")
    p.click("text=Start learning")
    p.wait_for_selector("#lesson:not([hidden])")
    course = p.evaluate("Courses.all().filter((c) => c.name === 'The game').at(-1)")
    assert not course["pages"] and '"from": [[' not in json.dumps(course)
    assert not errors, errors
    browser.close()
print("Links to PDFs, documents that Pip finds and leaving them out passed")
