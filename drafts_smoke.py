"""Planning goes on when the page is left or the app restarts, and nothing is read twice."""
import english
import json
import shutil
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=Path(__file__).parent / "ui"))
Thread(target=server.serve_forever, daemon=True).start()
# The stand-in for the tutor. "open" says how many parts it reads before it stalls.
TUTOR = """(()=>{
  if(window.origin==='null')return;
  window.asked=[];const stops=new Map();window.open_=Number(localStorage.testOpen??99);window.fail=localStorage.testFail||'';
  localStorage.setItem('lemmahop-device','d');
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  const wait=(ok)=>new Promise(r=>{const t=setInterval(()=>ok()&&(clearInterval(t),r()),15)});
  const answer=async r=>{
    if(fail)throw {code:fail,message:''};
    const data=JSON.parse(r.prompt.split('\\n')[1]);
    if(r.system.startsWith('You read a part')){
      asked.push('read '+data.passages[0].text.slice(0,9));
      await wait(()=>open_>0);open_--;
      return {ideas:data.passages.slice(0,3).map(p=>({name:'Idea '+p.n,content:'x',from:[p.n]}))}}
    if(r.system.startsWith('You plan courses')){
      asked.push('plan');await wait(()=>open_>0);
      const from=[(data.material||data.passages||[{from:[1]}])[0].from?.[0]||1];
      return {name:'Long book',about:'About the book.',gaps:'',paths:[{name:'Start',intro:'Why?',biome:'alpine',lessons:[1,2].map(n=>({name:'Step '+n,can:'do '+n,needs:[],from}))}]}}
    asked.push('other');throw {code:'failed',message:'Not today'}};
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='tutor_cancel')return stops.get(data.id)?.({code:'cancelled',message:''});
    if(cmd==='tutor'){const value=await Promise.race([answer(data.request),new Promise((_,no)=>stops.set(data.request.id,no))]);return {answer:JSON.stringify(value),data:value,usage:{input:1,output:1}}}
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    return null}}};
})()"""
# Three parts of 130 kB are what one source may have.
BOOK = "\n\n".join(f"Chapter{n:03d} " + ("word " * 200) for n in range(330))
ROW = ".draft"


def reads(p):
    return [x for x in p.evaluate("asked") if x.startswith("read")]


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    context = browser.new_context(reduced_motion="reduce", viewport={"width": 1100, "height": 900})
    p = context.new_page()
    p.set_default_timeout(8000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.add_init_script(TUTOR)
    url = f"http://127.0.0.1:{server.server_port}/"

    def start(open_=99, fail="", kept=0):
        # A click counts once the device has stored it, some milliseconds later.
        p.wait_for_function("async (n) => (await Material.drafts.all()).length === n", arg=kept)
        p.evaluate("([a,b])=>{localStorage.testOpen=a;localStorage.testFail=b}", [open_, fail])
        p.goto(url)
        p.wait_for_function("window.App && App.view()==='today'")

    p.goto(url)
    p.wait_for_function("window.App && App.view()==='today'")
    start(1)

    # --- a long book, and nobody waits for it
    p.evaluate("(text) => App.go('create', { goal: 'Read the book', files: [new File([text], 'book.txt')] })", BOOK)
    p.wait_for_selector(".file >> text=kB")
    p.click("text=Plan my course")
    p.wait_for_selector("text=1 of 3 parts")
    assert "You can leave this page" in p.inner_text("#outline") and p.evaluate("document.querySelector('#outline progress').value") > 0.3
    p.keyboard.press("Escape")
    assert p.evaluate("App.view()") == "today" and not p.locator("#toasts div").count(), "Leaving needs no warning any more"
    text = p.inner_text(ROW)
    assert "Pip plans “Read the book”" in text and "1 of 3 parts" in text, text
    # The row follows, and it leads back to the same page.
    p.evaluate("open_=1")
    p.wait_for_selector(".draft >> text=2 of 3 parts")
    p.click(".draft >> text=Open")
    assert "2 of 3 parts" in p.inner_text("#outline") and p.locator("#create .page").count() == 1
    first = reads(p)
    assert len(first) == 3 and len(set(first)) == 3

    # --- the app restarts in the middle: only the last part is missing
    start(0, kept=1)
    p.wait_for_selector(".draft >> text=2 of 3 parts")
    p.wait_for_function("asked.length === 1")
    assert reads(p)[0] in first
    p.evaluate("open_=99")
    p.wait_for_selector("text=The plan for “Long book” is ready")
    assert "1 path with 2 lessons" in p.inner_text(ROW) and p.evaluate("Courses.all().every((c) => c.name !== 'Long book')")
    assert p.locator("#toasts div").count() == 0, "The start page says it already"

    # --- a plan that is ready waits as well
    start(kept=1)
    p.wait_for_selector("text=The plan for “Long book” is ready")
    assert p.evaluate("asked").count("plan") == 0
    p.click(".draft .primary")
    assert p.input_value("[aria-label='Course name']") == "Long book" and p.input_value("input[aria-label='Lesson'] >> nth=1") == "Step 2"
    p.click("text=Start learning")
    p.wait_for_selector("#course:not([hidden])")
    c = p.evaluate("(() => { const c = Courses.all().find((c) => c.name === 'Long book'); return { pages: c.pages.length, from: c.plan.paths[0].lessons[0].from, id: c.pages[0].id, goal: c.target.goal } })()")
    assert c["pages"] == 1 and c["from"][0][0] == c["id"] and c["goal"] == "Read the book", c
    p.evaluate("App.go('today')")
    assert p.locator(ROW).count() == 0
    start()
    p.wait_for_timeout(300)
    assert p.locator(ROW).count() == 0, "A finished plan does not come back"

    # --- more lessons for a course: the way back leads to the plan in the making
    start(0)
    p.evaluate("(() => { const c = Courses.all().find((c) => c.name === 'Long book'); App.go('create', { course: c.id, pages: c.pages.map((p) => p.id) }) })()")
    p.wait_for_selector(".file >> text=kB")
    p.click("text=Plan the lessons")
    p.wait_for_selector("text=You can leave this page")
    p.evaluate("App.go('today')")
    assert "Pip plans “Long book”" in p.inner_text(ROW)
    p.evaluate("App.go('create', { course: Courses.all().find((c) => c.name === 'Long book').id })")
    assert "You can leave this page" in p.inner_text("#outline")
    assert not reads(p), "The same parts are known from the first time"
    # Stop gives the form back, and then nothing is left on the start page.
    p.click("#outline >> text=Stop")
    p.wait_for_selector("text=Plan the lessons")
    p.evaluate("App.go('today')")
    assert p.locator(ROW).count() == 0

    # --- a limit in the background passes by itself
    start(0)
    p.evaluate("App.go('create', { goal: 'Count well' })")
    p.click("text=Plan my course")
    p.wait_for_selector("text=You can leave this page")
    p.evaluate("App.go('today')")
    start(99, "limit", kept=1)
    p.wait_for_selector("text=usage limit")
    assert "It goes on by itself." in p.inner_text(ROW)
    # Somebody who is somewhere else hears about it.
    p.evaluate("App.go('mind'); fail=''; dispatchEvent(new Event('online'))")
    p.wait_for_selector("#toasts >> text=Look at it")
    p.evaluate("App.go('today')")
    p.wait_for_selector("text=The plan for “Long book” is ready")
    p.click(f"{ROW} >> [aria-label='Throw this plan away']")
    p.click("dialog >> text=Throw it away")
    p.wait_for_function("!document.querySelector('.draft')")
    start()
    p.wait_for_timeout(300)
    assert p.locator(ROW).count() == 0

    # --- a form with something in it waits too, but a new goal gets a new page
    p.click("text=New course >> nth=-1")
    p.fill("#goalText", "Something about")
    p.evaluate("App.go('today')")
    assert p.locator(ROW).count() == 0
    p.click("text=New course >> nth=-1")
    assert p.input_value("#goalText") == "Something about"
    p.evaluate("App.go('create', { goal: 'Another thing' })")
    assert p.input_value("#goalText") == "Another thing" and p.evaluate("Material.drafts.all().then((x) => x.length)") == 0
    assert not errors, errors
    browser.close()
print("Plans in the background passed")
