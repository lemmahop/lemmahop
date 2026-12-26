"""Finding the starting point: hard questions first, skipping, and lessons that return after a missed recall."""
import english
import shelf
from datetime import datetime, timedelta
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import shutil
from zoneinfo import ZoneInfo

from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
MONDAY = datetime(2030, 3, 4, 18, 0, tzinfo=ZoneInfo("Europe/Berlin"))

# Eight lessons in a row. The answer to a question about lesson n is n.
TUTOR = """(()=>{
  window.calls=[];window.hold=new Set();window.broken=false;
  localStorage.getItem('lemmahop-studio-1')||localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  const names=[1,2,3,4,5,6,7,8].map(n=>'Idea '+n), number=(n,text)=>({type:'check',kind:'number',prompt:text+' '+n+'?',answer:n,tolerance:0,why:'It is '+n+'.'});
  const solved=x=>{
    const own=x.prompt.match(/question (\\d+)\\?$/),k=window.source?.find(y=>y.prompt===x.prompt);
    return own?own[1]:k.kind==='sort'?x.items.map(t=>k.bins[k.items.find(i=>i.text===t).bin]).join(' | '):k.kind==='order'?k.items.join(' | '):Lesson.solution(k)};
  const answer=async r=>{
    const s=r.system, data=JSON.parse(r.prompt.split('\\n')[1]);
    const kind=s.startsWith('You plan courses')?'plan':s.startsWith('You write lessons')?'lesson':s.startsWith('You test')?'solve':s.startsWith('You find out')?'find':s.startsWith('Somebody has shown')?'entries':'?';
    calls.push({kind,name:data.lesson?.name||'',data});
    while(hold.has(kind))await new Promise(r=>setTimeout(r,20));
    if(kind==='plan')return {name:'Eight ideas',about:'All of it.',paths:[0,4].map(k=>({name:'Path '+k,intro:'Why?',biome:'alpine',lessons:names.slice(k,k+4).map((name,i)=>({name,can:'use '+name,needs:k+i?[names[k+i-1]]:[]}))}))};
    if(kind==='find'){if(broken)throw {code:'limit',message:''};return {questions:data.ask_about.map(n=>({lesson:n,uses:n>1?[n-1]:[],check:number(n,'Hard question')}))}}
    if(kind==='entries')return {entries:data.lessons.map(t=>({n:t.n,summary:'The core of '+t.name+'.',ask:'Explain '+t.name+'.',points:['one','two'],check:number(Number(t.name.slice(5)),'Entry question')}))};
    if(kind==='solve')return {errors:[],checks:data.steps.filter(x=>x.type==='check').map(x=>({step:x.step,doubt:'',answer:solved(x)}))};
    if(kind==='lesson'){const {steps,cards}=structuredClone(Courses.bundled('learning').areas[0].lessons[0]);window.source=[...steps,...cards];return {steps:[{type:'text',text:'This page is about '+data.lesson.name+'.'},...steps.slice(1)],cards:[],concept:data.lesson.name}}
    throw {code:'failed',message:'No drawing today'};
  };
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='tutor'){const value=await answer(data.request);return {answer:JSON.stringify(value),data:value,usage:{input:1,output:1}}}
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    return null}}};
})()"""


def fits(p):
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth"), p.evaluate("App.view()")


def question(p, n):
    p.wait_for_selector(f"#lesson .check:not(:has(.feedback)) :text('question {n}?')")


def reply(p, n=None):
    if n is None:
        p.click("#unsure")
    else:
        p.fill("#lesson .check input", str(n))
        p.keyboard.press("Enter")
    p.wait_for_selector("#lesson .check .feedback")


def main(p):
    p.fill("#today .askBox input[type=text]", "Eight ideas")
    p.click("#today button:text-is('Plan a course')")
    p.evaluate("hold.add('find')")
    p.click("#create button:text-is('Plan my course')")
    p.click("#outline button:text-is('Skip what I know')")
    # While the first question is written the page explains what will happen.
    p.wait_for_selector("#lesson h1:text-is('Let’s find your starting point')")
    assert p.locator("#deck button.primary").is_disabled() and not p.locator("#askPip").count()
    p.keyboard.press("a")
    assert not p.evaluate("Player.context()")
    fits(p)
    # Only the first lesson is written before it is clear which ones are needed.
    p.wait_for_function("Courses.lessons(Courses.current()).length===1&&!Writer.busy(Courses.current().id)")
    p.wait_for_timeout(900)
    assert p.evaluate("calls.filter(c=>c.kind==='lesson').map(c=>c.name)") == ["Idea 1"]
    p.evaluate("hold.clear()")
    p.click("#deck button.primary:not([disabled])")
    # The hardest comes first. After a miss it gets clearly easier.
    question(p, 8)
    reply(p)
    assert "Then this stays in your course: Idea 8" in p.inner_text("#lesson")
    p.click("#deck button.primary")
    question(p, 4)
    # Leaving and coming back continues with the same answers.
    p.click("#back")
    p.wait_for_selector("#stopCard button:text-is('Continue the questions')")
    p.click("#stopCard button:text-is('Continue the questions')")
    question(p, 4)
    reply(p, 4)
    assert "points to 4 lessons you can skip" in p.inner_text("#lesson"), p.inner_text("#lesson")
    p.click("#deck button.primary")
    # One solved question is not enough for four lessons.
    question(p, 2)
    reply(p, 2)
    p.click("#deck button:text-is('That’s enough')")
    p.wait_for_selector("#startingPoint h1:has-text('Idea 5')")
    assert "You skip 4 of 8 lessons" in p.inner_text("#startingPoint")
    fits(p)
    # The learner has the last word.
    p.click("#startingPoint button[aria-label='Keep the lesson Idea 3']")
    assert "You start with “Idea 3”" in p.inner_text("#startingPoint") and "You skip 3 of 8" in p.inner_text("#startingPoint")
    p.click("#deck button:has-text('Start here')")
    p.wait_for_function("Courses.lessons(Courses.current()).filter(t=>t.brief).length===2")
    p.wait_for_function("Courses.lessons(Courses.current()).some(t=>t.name==='Idea 3')&&!Writer.busy(Courses.current().id)")
    c = p.evaluate("""(()=>{const c=Courses.current(),id=n=>Courses.lessons(c).find(t=>t.name==='Idea '+n)?.id;
      return {done:Courses.lessons(c).filter(t=>Courses.done(c,t.id)).map(t=>t.name),next:Courses.next(c).name,
        due:[1,2,4].map(n=>Math.round((c.memory[id(n)].due-Date.now())/864e5)),told:calls.find(x=>x.kind==='lesson'&&x.name==='Idea 3').data.learner.skipped_because_already_known}})()""")
    assert c["done"] == ["Idea 1", "Idea 2", "Idea 4"] and c["next"] == "Idea 3", c
    assert c["told"] == ["Idea 1", "Idea 2", "Idea 4"]
    p.evaluate("App.go('course',{id:Courses.current().id})")
    assert p.locator("#map .stop[data-state=known]").count() == 3
    p.click("#map .stop[aria-label*='Idea 2']")
    assert "Skipped" in p.inner_text("#stopCard") and p.locator("#stopCard button:text-is('Take the lesson')").count()
    assert p.locator("#stopCard button:text-is('Read the summary')").count()
    fits(p)
    # Days later the skipped ideas are asked. A miss brings the lesson back.
    p.clock.set_system_time(MONDAY + timedelta(days=max(c["due"]) + 1))
    p.evaluate("App.go('today')")
    p.click("#today .hero button.primary")
    seen = set()
    for _ in range(3):
        p.wait_for_selector("#lesson .check:not(:has(.feedback))")
        n = int(p.text_content("#lesson .step > .kind").split(" · ")[0].split()[-1])
        seen.add(n)
        if n == 1:
            # Its lesson was written before it was skipped, so it asks a question of that lesson.
            s = p.evaluate("Player.context().open")
            assert s["kind"] == "choice", s
            p.click(f"#lesson .option[data-index='{s['correct']}']")
            p.wait_for_selector("#lesson .check .feedback")
        else:
            reply(p, None if n == 2 else n)
        if n == 2:
            assert "Its lesson is back in your course" in p.inner_text("#lesson")
        p.click("#deck button.primary")
    assert seen == {1, 2, 4}
    p.wait_for_selector("#lesson .lessonRow:has-text('Idea 2'):has-text('lesson is back')")
    left = p.evaluate("(()=>{const c=Courses.all().find(c=>c.name==='Eight ideas');return [c.done.length,Object.keys(c.skipped).length,Placement.rows(c).filter(t=>!t.done)[0].name]})()")
    assert left == [2, 0, "Idea 2"], left
    p.wait_for_function("Courses.lessons(Courses.all().find(c=>c.name==='Eight ideas')).some(t=>t.name==='Idea 2'&&!t.brief)")
    print("Hard first, easier after a miss, confirmed, skipped, recalled and returned", flush=True)


def trouble(p):
    """No usable question: say why and leave a way out."""
    p.evaluate("""()=>{broken=true;App.go('course',{id:'chance'})}""")
    p.click("#stopCard button:text-is('Skip what I know')")
    p.wait_for_selector("#lesson .notice:has-text('usage limit')")
    p.evaluate("broken=false")
    p.click("#deck button:has-text('Try again')")
    p.click("#deck button.primary:not([disabled]):has-text('Show the first question')")
    # A course that is already written works as well.
    question(p, 10)
    reply(p, 10)
    p.click("#deck button.primary")
    p.wait_for_selector("#lesson .check:not(:has(.feedback))")
    reply(p, int(p.inner_text("#lesson .check .prompt").strip().rstrip("?").split()[-1]))
    p.click("#deck button:text-is('That’s enough')")
    p.click("#deck button:has-text('Start here')")
    c = p.evaluate("(()=>{const c=Courses.get('chance');return [c.done.length,c.done.length===Object.keys(c.memory).length,c.done.length===Object.keys(c.skipped).length]})()")
    assert c[0] >= 2 and c[1:] == [True, True], c
    print("Errors explained, written courses work", flush=True)


for work, width in ((main, 390), (trouble, 1180)):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        p = browser.new_page(viewport={"width": width, "height": 844}, reduced_motion="reduce", timezone_id="Europe/Berlin")
        p.set_default_timeout(30000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.clock.install(time=MONDAY)
        p.add_init_script(TUTOR)
        p.goto(f"http://127.0.0.1:{server.server_port}/")
        shelf.examples(p)
        work(p)
        assert not errors, errors
        browser.close()
print("Placement passed")
