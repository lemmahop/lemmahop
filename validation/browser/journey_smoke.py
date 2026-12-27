"""Learning over weeks: misses, recalls when they are due, what you know, a deadline. Then a course from a goal with a simulated tutor."""
import english
import shelf
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
import os
import re
import shutil
from zoneinfo import ZoneInfo
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{server.server_port}/"
MONDAY = datetime(2030, 3, 4, 18, 0, tzinfo=ZoneInfo("Europe/Berlin"))


def session(work, width, script=""):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        p = browser.new_page(viewport={"width": width, "height": 844}, reduced_motion="reduce", timezone_id="Europe/Berlin")
        p.set_default_timeout(30000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        p.clock.install(time=MONDAY)
        if script:
            p.add_init_script(script)
        p.goto(URL)
        shelf.examples(p)
        work(p)
        assert not errors, errors
        browser.close()


def fits(p):
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")


def press(p, key):
    """A person is slower than one frame. By then the answered control has lost the focus."""
    p.wait_for_function("!document.activeElement?.disabled")
    p.keyboard.press(key)


OPEN = "#lesson div.check:not(:has(.feedback))"


def solve(p, box, s, grade="Got it"):
    kind = s["kind"]
    if kind == "choice":
        return box.locator(f".option[data-index='{s['correct']}']").click()
    if kind in ("number", "gap"):
        # Typed key by key. fill() would also work in a field that swallows every key.
        value = str(s["answer"] if kind == "number" else s["accept"][0])
        box.locator("input").press_sequentially(value)
        assert box.locator("input").input_value() == value, "Typing does not work"
        return p.keyboard.press("Enter")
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
        return box.locator(f".grades button:has-text('{grade}')").click()
    p.click("#deck .primary")


def learn(p, course, lesson, miss=0):
    """Finish an open lesson. The first `miss` scored questions are given up and must come back before the end."""
    queue = p.evaluate("([c,t])=>Lesson.steps(Courses.find(Courses.get(c),t).lesson).filter(s=>s.type==='check')", [course, lesson])
    asked, missed, back = sum(1 for s in queue if not s.get("guess") and s["kind"] != "explain"), [], 0
    while not p.locator("#lesson .finish").count():
        if not p.locator(OPEN).count():
            p.keyboard.press("Enter")
            continue
        s, box = queue.pop(0), p.locator("#lesson div.check").last
        if s.get("again"):
            assert "One more look" in box.inner_text() and len(queue) >= 1
            back += 1
        if len(missed) < miss and s["kind"] == "choice" and not s.get("guess"):
            wrong = (s["correct"] + 1) % len(s["options"])
            box.locator(f".option[data-index='{wrong}']").click()
            assert "Not quite" in box.inner_text()
            p.click("#unsure")
            assert "Here is how it works" in box.inner_text()
            missed.append(s["options"][wrong]["why"])
            queue.insert(len(queue) - 1, {**s, "again": True})
            continue
        if not queue:
            assert "The lesson is hidden" in p.inner_text("#lesson")
            assert p.locator("#lesson .step.text").first.is_hidden()
        solve(p, box, s)
    assert back == miss and not queue
    said = p.inner_text("#lesson .finish")
    assert (f"{asked - miss} of {asked} right" if miss else f"All {asked} questions right") in said, said
    if miss:
        assert f"Worth remembering · {miss}" in said
    fits(p)
    return missed


def at(p, days, hour=18):
    p.clock.set_system_time(MONDAY.replace(hour=hour) + timedelta(days=days))
    p.reload()


def card(p, lesson):
    """The question of this lesson that is open now."""
    return p.evaluate("""(t)=>{const said=[...document.querySelectorAll('#lesson div.check')].at(-1).textContent,e=document.createElement('div');
      return Lesson.cards(Courses.find(Courses.get('learning'),t).lesson).find((s)=>{showMath(e,s.prompt.split('___')[0]);return said.includes(e.textContent)})}""", lesson)


# --- weeks with one course ------------------------------------------------------------
def weeks(p):
    names = p.evaluate("Object.fromEntries(Courses.lessons(Courses.get('learning')).map(t=>[t.id,t.name]))")
    a, b, c = list(names)[:3]
    p.click("#places button[data-view=mind]")
    assert "Every idea you learn becomes a plant" in p.inner_text("#mind")
    p.click("#mind button:text-is('Start with a lesson')")
    p.click("#today button:text-is('Start your first lesson')")
    assert "You will explain this to Lemma" in p.inner_text("#lesson .lessonHead")
    first = learn(p, "learning", a, miss=1)
    assert "Planted. It needs a short recall in 2 days" in p.inner_text("#lesson .finish")
    p.click("#deck button:text-is('Done for today')")
    assert p.inner_text("#today h1") == "Done for today"
    assert "1 new lesson. The next recall is due in 2 days." in p.inner_text("#today .hero")
    p.click("#today button:text-is('One more lesson')")
    second = learn(p, "learning", b, miss=1)
    # What you know, with the two wrong ideas. One is settled by hand.
    p.click("#back")
    p.click("#back")
    assert p.locator("#today .week li.on").count() == 1
    p.click("#places button[data-view=mind]")
    assert "You would recall about 2 of 2 ideas today" in p.inner_text("#mind h2")
    assert p.locator("#mind .slips li").count() == 2
    slip = lambda why: p.locator("#mind .slips li").filter(has_text=re.split(r"[$*]", why)[0][:40])
    slip(second[0]).locator("button:text-is('This is clear now')").click()
    assert not slip(second[0]).count() and slip(first[0]).count() == 1
    p.click("#mind button:text-is('Due now')")
    assert "Nothing is due right now." in p.inner_text("#mind")
    p.click("#mind button:text-is('All')")
    p.fill("#mind input[type=search]", names[b])
    p.wait_for_selector(f"#found .hits strong >> text={names[b]}")
    assert not p.is_visible("#mind tbody tr")
    p.fill("#mind input[type=search]", "")
    assert p.is_visible("#mind tbody tr")
    fits(p)
    # Nothing is asked before its time.
    at(p, 1)
    assert "recall" not in p.inner_text("#today h1") and p.inner_text("#today h1") == names[c]
    # Three days later both ideas are due, on every page.
    at(p, 3)
    assert p.inner_text("#today h1") == "2 recalls, then a new lesson"
    assert p.inner_text("#today .courseCard .chip.due") == "2 due"
    p.click("#today .courseCard button.open:has-text('How learning works')")
    assert p.locator("#map .stop[data-state=due]").count() == 2
    p.click("#back")
    p.click("#today .hero .primary")
    asked, prompts = [], []
    for round in range(3):
        box = p.locator(OPEN)
        origin = p.locator("#lesson .step > .kind").first
        text = box.inner_text()
        lesson = next(t for t in (a, b) if names[t] in origin.text_content())
        asked.append(lesson)
        s = card(p, lesson)
        prompts.append(s["prompt"])
        assert ("One more look" if len(asked) == 3 else "From memory") in text
        assert origin.is_hidden() and p.locator("#lesson .step.text").count() == 0, "Neither the name nor the lesson is in view"
        # The lessons ended with an explanation, so this is something else.
        assert s["kind"] != "explain", s
        if round:
            solve(p, p.locator("#lesson div.check").last, s)
        else:
            p.click("#unsure")
        p.wait_for_selector("#lesson div.check .feedback")
        said = p.inner_text("#lesson div.check")
        assert names[lesson] in origin.inner_text() and ("Next recall" in said) == (round < 2), said
        assert ("Next recall tomorrow" in said) == (round == 0), said
        fits(p)
        press(p, "Enter")
    lost, kept = asked[:2]
    assert len(set(prompts)) == 3, "A missed idea is asked from another side"
    assert asked[2] == lost != kept
    said = p.inner_text("#lesson .finish")
    assert "1 of 2 still there" in said and names[c] in said
    assert "tomorrow" in p.inner_text(f"#lesson .finish .lessonRow:has-text('{names[lost]}')")
    assert "tomorrow" not in p.inner_text(f"#lesson .finish .lessonRow:has-text('{names[kept]}')")
    p.click("#deck button:has-text('On to the new lesson')")
    assert p.inner_text("#lesson h1") == names[c]
    p.click("#back")
    # The next morning only the forgotten idea returns, with another question.
    at(p, 4, hour=8)
    assert p.inner_text("#today h1").startswith("1 recall")
    p.click("#today .hero .primary")
    s = card(p, lost)
    assert s["prompt"] not in prompts
    if s["kind"] != "explain":
        solve(p, p.locator(OPEN), s)
        assert "Next recall" in p.inner_text("#lesson div.check")
        press(p, "Enter")
    else:
        solve(p, p.locator("#lesson div.check"), s)
    assert "All of it is still there" in p.inner_text("#lesson .finish")
    p.click("#deck button:text-is('Enough for today')")
    if lost == a:
        p.click("#places button[data-view=mind]")
        assert not p.locator("#mind .slips").count(), "A correct recall settles the mistake"
        p.click("#places button[data-view=today]")
    # An exam day. Recalling must look better than stopping.
    p.click("#today button[aria-label='Options for How learning works']")
    p.click(".menu button:text-is('Goal and pace')")
    p.fill("dialog[open] textarea >> nth=0", "Study for my finals")
    p.fill("dialog[open] input[type=date]", "2030-04-07")
    p.click("dialog[open] button:text-is('Save')")
    p.reload()
    p.click("#places button[data-view=mind]")
    exam = p.locator("#mind section.panel").filter(has_text="days left")
    text = exam.inner_text()
    assert "30 days left" in text and "3 lessons are left, about one every 9 days." in text, text
    keep, stop = (int(n) for n in re.findall(r"(\d+)\s?%", text))
    assert 0 < stop < keep <= 40, (keep, stop)
    fits(p)
    p.click("#places button[data-view=today]")
    p.click("#today button[aria-label='Options for How learning works']")
    p.click(".menu button:text-is('Goal and pace')")
    assert p.input_value("dialog[open] textarea >> nth=0") == "Study for my finals"
    # Fewer recalls move the dates of this course at once. The default is 90 %.
    recalls = p.get_by_label("Recalls")
    assert recalls.input_value() == "0.9" and "4 times in its first year" in p.inner_text("#recallEffect")
    dates = "Courses.lessons(Courses.get('learning')).filter(t=>Courses.done(Courses.get('learning'),t.id)).map(t=>Memory.get(Courses.get('learning'),t.id).due)"
    before = p.evaluate(dates)
    recalls.select_option("0.85")
    assert "3 times in its first year" in p.inner_text("#recallEffect")
    fits(p)
    if os.environ.get("SHOTS"):
        p.screenshot(path=f"{os.environ['SHOTS']}/recalls-{p.viewport_size['width']}.png")
    p.click("dialog[open] button:text-is('Save')")
    p.reload()
    later = p.evaluate(dates)
    assert all(b >= a for a, b in zip(before, later)) and sum(later) > sum(before), (before, later)
    # Pip's prompts get the goal, not this setting.
    assert p.evaluate("Courses.get('learning').retention") == 0.85 and "retention" not in p.evaluate("JSON.stringify(Courses.get('learning').target)")
    p.click("#today button[aria-label='Options for How learning works']")
    p.click(".menu button:text-is('Goal and pace')")
    p.get_by_label("Recalls").select_option("0.9")
    p.click("dialog[open] button:text-is('Save')")
    assert p.evaluate(dates) == before
    # After the exam the forecast is gone. A deleted course takes its memories along.
    at(p, 40)
    p.click("#places button[data-view=mind]")
    assert "days left" not in p.inner_text("#mind") and p.locator("#mind tbody .chip.due").count() == 2
    p.click("#places button[data-view=today]")
    for button in ("Cancel", "Delete"):
        p.click("#today button[aria-label='Options for How learning works']")
        p.click(".menu button:text-is('Delete')")
        p.click(f"dialog[open] button:text-is('{button}')")
        p.wait_for_selector("dialog[open]", state="detached")
        p.wait_for_selector("#today .courseCard:has-text('How learning works')", state="visible" if button == "Cancel" else "detached")
    assert "How learning works" in p.inner_text("#today .nextList")
    p.click("#places button[data-view=mind]")
    assert "Every idea you learn becomes a plant" in p.inner_text("#mind")
    print("Misses, due recalls, what you know, deadline and deletion passed")


# --- a course from a goal ----------------------------------------------------------------
# A tutor inside the page. Its log and switches live in sessionStorage, so they survive a reload.
TUTOR = r"""(()=>{
  const get=k=>JSON.parse(sessionStorage.getItem(k)||"null"), set=(k,v)=>sessionStorage.setItem(k,JSON.stringify(v));
  window.calls=()=>get("calls")||[]; window.mock={get,set};
  const gate=k=>new Promise(r=>{const t=setInterval(()=>{if(!get("hold "+k)){clearInterval(t);r()}},20)});
  if(!localStorage.getItem("lemmahop-studio-1"))localStorage.setItem("lemmahop-studio-1",JSON.stringify({tutor:{provider:"claude"}}));
  const lesson=(name,note="")=>{
    const {steps,cards}=structuredClone(window.source??=Courses.bundled("learning").areas[0].lessons[0]);
    return {steps:[{type:"text",text:"This page is about "+name+"."+note},...steps.slice(1)],cards,concept:name};
  };
  const plan=(data,wish)=>({name:"Fair decisions",about:"Decide under uncertainty.",paths:data.passages
    ?[{name:"From my notes",intro:"What the notes teach.",biome:"marsh",lessons:[{name:"Notes on odds",can:"read odds",needs:[],from:[1,2]}]}]
    :[{name:"Odds",intro:"How likely is it?",biome:"alpine",lessons:["Counting chances","Comparing bets",wish?"Short finish":"Long detour"].map(name=>({name,can:"use "+name,needs:[]}))},
      {name:"Decisions",intro:"What to do now?",biome:"autumn",lessons:["Choosing well","Too much"].map(name=>({name,can:"use "+name,needs:["Counting chances"]}))}]});
  async function answer(r,say){
    const line=r.prompt.split("\n")[1], data=JSON.parse(line), s=r.system;
    const kind=s.startsWith("You plan courses")?"plan":s.startsWith("You write lessons")?"lesson":s.startsWith("You test a lesson")?"solve":s.startsWith("You repair")?"fix":s.startsWith("You draw")?"draw":"?";
    const name=data.lesson?.name||data.lesson||"";
    set("calls",[...calls(),{kind,name,prompt:r.prompt}]);
    if(kind==="plan"){
      const text=JSON.stringify(plan(data,data.change_this_about_the_plan)), cut=text.indexOf("}",text.indexOf('"lessons"'))+1;
      say(text.slice(0,cut)); await gate("plan"); say(text.slice(cut));
      return JSON.parse(text);
    }
    if(kind==="lesson"){
      await gate(name);
      if((get("broken")||[]).includes(name))return {steps:[],cards:[],concept:name};
      const made=lesson(name,data.current_version?" Rewritten.":"");
      if(name==="Counting chances"&&!data.current_version){const q=made.steps.find(x=>x.kind==="choice"&&!x.guess);q.correct=(q.correct+1)%q.options.length;q.options.forEach((o,i)=>{if(i!==q.correct)o.why||="Look again."})}
      return made;
    }
    const all=lesson(""), key=[...all.steps,...all.cards];
    if(kind==="solve")return {errors:[],checks:data.steps.filter(x=>x.type==="check").map(x=>{
      const k=key.find(y=>y.prompt===x.prompt);
      return {step:x.step,doubt:"",answer:k.kind==="sort"?x.items.map(t=>k.bins[k.items.find(i=>i.text===t).bin]).join(" | "):k.kind==="order"?k.items.join(" | "):Lesson.solution(k)}})};
    if(kind==="fix"){const at=Number(r.prompt.split("Problems:")[1].match(/Step (\d+)/)[1]);return {changes:[{at,step:key.find(y=>y.prompt===data.steps[at-1].prompt)}]}}
    throw {code:"failed",message:"No drawing today"};
  }
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==="tutor_tools")return {claude:"1.0",codex:null};
    if(cmd==="tutor_cancel"){set("cancelled",(get("cancelled")||0)+1);window.stopped?.(data.id);return null}
    if(cmd==="tutor"){
      const {request,onEvent}=data;
      const stop=new Promise((_,no)=>{const old=window.stopped;window.stopped=id=>{old?.(id);if(id===request.id)no({code:"cancelled",message:""})}});
      const value=await Promise.race([answer(request,json=>onEvent.onmessage({json})),stop]);
      return {answer:JSON.stringify(value),data:value,usage:{input:100,output:25}};
    }
    if(cmd==="identity")return data.action==="bundled"?false:"none";
    return null;
  }}};
})()"""


def creation(p):
    calls = lambda kind, name=None: [c for c in p.evaluate("calls()") if c["kind"] == kind and name in (None, c["name"])]
    hold = lambda name, on: p.evaluate("([k,v])=>mock.set('hold '+k,v)", [name, on])
    written = lambda n: p.wait_for_function("n=>Courses.lessons(Courses.current()).length===n", arg=n)
    stop = lambda name: p.locator("#map .stop").filter(has_text=name)
    choose = lambda name: stop(name).evaluate("b=>b.click()")

    # The plan appears while it is written. Stopping returns to the question.
    hold("plan", True)
    p.fill("#today .askBox input[type=text]", "Make decisions under uncertainty")
    p.click("#today .askBox button:text-is('Plan a course')")
    assert p.input_value("#goalText") == "Make decisions under uncertainty"
    fits(p)
    p.fill("#create .fields textarea", "Basic algebra")
    # Material and a deadline are asked for only when somebody wants them.
    assert not p.is_visible("#create .ways") and not p.is_visible("#create input[type=date]")
    p.click("#create .extra button:has-text('Exam or deadline')")
    p.fill("#create input[type=date]", "2030-10-12")
    p.click("#create button:text-is('Plan my course')")
    p.wait_for_selector("#outline .planLesson")
    assert p.locator("#outline .planLesson").all_inner_texts()[0].startswith("Counting chances") and p.locator("#outline .planLesson").count() == 1
    p.click("#outline button:text-is('Stop')")
    p.wait_for_selector("#goalText")
    assert p.input_value("#goalText") == "Make decisions under uncertainty" and p.evaluate("mock.get('cancelled')") == 1
    p.evaluate("mock.set('broken',['Comparing bets'])")
    p.click("#create button:text-is('Plan my course')")
    p.wait_for_selector("#outline .planLesson")
    hold("plan", False)
    p.wait_for_selector("#outline button:text-is('Start learning')")
    assert all("Basic algebra" in c["prompt"] and "2030-10-12" in c["prompt"] for c in calls("plan"))
    # Change it in words, rename a lesson, leave one out.
    p.fill("#outline .askLine input", "Shorter please")
    p.click("#outline button:text-is('Change the plan')")
    p.wait_for_function("[...document.querySelectorAll('#outline input')].some(x=>x.value==='Short finish')")
    assert "previous_plan" in calls("plan")[-1]["prompt"] and "Shorter please" in calls("plan")[-1]["prompt"]
    p.locator("#outline input[aria-label=Lesson]").nth(3).fill("Choosing calmly")
    p.click("#outline button[aria-label='Leave out Too much']")
    assert p.locator("#outline .planLesson").count() == 4
    fits(p)
    assert not p.evaluate("Courses.all().some(c=>c.plan)"), "Nothing is saved before the learner agrees"
    p.click("#outline button:text-is('Start learning')")
    p.wait_for_selector("#lesson:not([hidden]) h1:text-is('Counting chances')")
    p.click("#back")
    p.wait_for_selector("#course:not([hidden]) .stop")
    assert p.locator("#map .stop").count() == 4 and "0 of 4 lessons" in p.inner_text("#where")
    # The first lesson had a wrong key. A second reader found it and it was repaired.
    written(1)
    assert len(calls("fix")) >= 1 and "A careful reader answered" in calls("fix")[-1]["prompt"]
    right, stored = p.evaluate("""()=>{const own=s=>s.find(x=>x.kind==='choice'&&!x.guess);
      const a=own(Courses.bundled('learning').areas[0].lessons[0].steps), b=own(Courses.lessons(Courses.current())[0].steps);return [a.options[a.correct].text,b.options[b.correct].text]}""")
    assert right == stored
    # The second lesson fails. The course stays usable, and it is tried again by itself.
    p.wait_for_function("calls().filter(c=>c.kind==='lesson'&&c.name==='Comparing bets').length===2")
    p.wait_for_function("!Writer.busy(Courses.current().id)")
    choose("Comparing bets")
    assert "Write it now" in p.inner_text("#stopCard")
    # First only the repair is asked for again, then everything.
    for tries, seconds in ((3, 22), (5, 42)):
        p.wait_for_timeout(500)  # let the queue look once and find nothing to do yet
        p.clock.fast_forward(seconds * 1000)
        p.wait_for_function("n=>calls().filter(c=>c.kind==='lesson'&&c.name==='Comparing bets').length===n", arg=tries)
        p.wait_for_function("!Writer.busy(Courses.current().id)")
    p.wait_for_selector("#stopCard button:text-is('Try again')")
    assert "not usable" in p.inner_text("#stopCard")
    p.evaluate("mock.set('broken',[])")
    p.click("#stopCard .primary")
    written(2)
    p.wait_for_selector("#stopCard button:text-is('Start')")
    assert not calls("lesson", "Short finish"), "Only two lessons are written ahead"
    # Learning the first one makes the third one due for writing. A restart continues without a new plan.
    choose("Counting chances")
    hold("Short finish", True)
    p.click("#stopCard .primary")
    course, first = p.evaluate("[Courses.current().id, Courses.lessons(Courses.current())[0].id]")
    assert "This page is about Counting chances." in p.inner_text("#lesson")
    learn(p, course, first)
    p.click("#deck button:text-is('Map')")
    p.wait_for_function("calls().some(c=>c.kind==='lesson'&&c.name==='Short finish')")
    plans = len(calls("plan"))
    p.reload()
    p.click("#today .courseCard button.open:has-text('Fair decisions')")
    p.wait_for_function("calls().filter(c=>c.kind==='lesson'&&c.name==='Short finish').length===2")
    p.click("#courseTabs button:has-text('Contents')")
    p.wait_for_selector("#sidePanel .lessonRow:has-text('Short finish'):has-text('writing')")
    p.click("#sidePanel button:text-is('Pause')")
    p.wait_for_function("!Writer.busy(Courses.current().id)")
    hold("Short finish", False)
    p.wait_for_selector("#sidePanel .notice:has-text('Writing is paused.')")
    assert p.evaluate("Courses.lessons(Courses.current()).length") == 2
    p.click("#sidePanel button:text-is('Write everything now')")
    written(4)
    assert len(calls("plan")) == plans and calls("lesson", "Choosing calmly")
    assert p.evaluate("Courses.lessons(Courses.current()).map(t=>t.name)") == ["Counting chances", "Comparing bets", "Short finish", "Choosing calmly"]
    if p.is_visible("#sidePanel"):
        p.click("#sidePanel button[aria-label=Close]")
    # A different version of a learned lesson keeps what was learned.
    choose("Counting chances")
    p.click("#stopCard button:text-is('Read it again')")
    memory = p.evaluate("JSON.stringify(Courses.current().memory)")
    p.click("#lesson button[aria-label='More for this lesson']")
    p.click(".menu button:text-is('Explain this lesson differently')")
    p.click("dialog[open] button:text-is('Shorter')")
    p.click("dialog[open] button:text-is('Write it again')")
    p.wait_for_selector("#lesson:has-text('Rewritten.')")
    assert p.evaluate("[JSON.stringify(Courses.current().memory), Courses.current().done.length]") == [memory, 1]
    # Notes become lessons that remember their passages.
    p.click("#back")
    p.click("#courseTabs button:has-text('Add')")
    p.click("#create .ways button:has-text('Text')")
    p.fill("#create textarea[aria-label=Text]", "# Odds\n" + "Odds compare wins with losses. " * 20 + "\n# Payout\n" + "A payout is fair when it matches the odds. " * 20)
    p.click("#create button:text-is('Add')")
    p.click("#create button:text-is('Plan the lessons')")
    p.click("#outline button:text-is('Add to the course')")
    p.wait_for_selector("#course:not([hidden]) .stop")
    written(5)
    assert '"already_in_course":["Counting chances"' in calls("plan")[-1]["prompt"]
    assert "A payout is fair" in calls("lesson", "Notes on odds")[-1]["prompt"]
    assert p.evaluate("(()=>{const c=Courses.current(),t=Courses.lessons(c).at(-1);return t.from.length===2&&t.from.every(([x])=>x===c.pages[0].id)})()")
    fits(p)
    p.click("#gear")
    p.click("#tutorSettings")
    assert "tokens" in p.inner_text("#usageTotals")
    print("Streamed plan, repair, retry, restart, pause, rewrite and material passed")


with ThreadPoolExecutor(3) as pool:
    for job in [pool.submit(session, weeks, 390), pool.submit(session, creation, 1180, TUTOR)]:
        job.result()
