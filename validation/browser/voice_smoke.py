"""Speaking is checked before the recording starts, a recording survives a failure, right answers are celebrated."""
import english
import shelf
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import os
import shutil

from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
APP = """(()=>{
  window.ops=[];window.sent=[];window.broken=window.silent=window.held=false;
  // What lies on the disk, and how far a download is.
  const sizes={tiny:77691713,base:147951465,small:487601967,turbo:574041195};
  window.disk={here:[],files:['/models/large.bin','/models/other.bin'],loading:null,end:null};
  const chosen=(r)=>r.path||r.model||['turbo','small','base','tiny'].find((m)=>disk.here.includes(m))||'tiny',
    need=(r)=>{const c=chosen(r);return r.path?(!disk.files.includes(c)?'path':c.includes('other')?'format':'ready'):disk.here.includes(c)?'ready':'model'};
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:null,codex:null};
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    if(cmd!=='studio')return null;
    const r=data.request,op=r.op;ops.push(op);
    if(op==='voiceReady')return need(r);
    if(op==='speechModels')return JSON.stringify({models:Object.entries(sizes).map(([id,bytes])=>({id,bytes,here:disk.here.includes(id)})),need:need(r),using:r.path?null:chosen(r),preset:null,loading:disk.loading});
    if(op==='speechDownload'){disk.loading={id:r.model,done:sizes[r.model]/4};
      return new Promise((done,fail)=>{disk.end=(why)=>{disk.loading=null;if(why)fail(why);else{disk.here.push(r.model);done('')}}})}
    if(op==='speechStop'){disk.end('The download was stopped.');return ''}
    if(op==='speechRemove'){disk.here=disk.here.filter((m)=>m!==r.model);return ''}
    if(op==='voice')sent.push({model:r.model,path:r.path,prompt:r.prompt});
    if(op==='voice'){if(broken)throw 'Server gone.';while(held)await new Promise((r)=>setTimeout(r,20));if(silent)return ' ';return ' Because the goal was met. '}
    return null}}};
})()"""


def speaking(p):
    p.evaluate("()=>{voiceIO.start=async()=>{ops.push('start');return async(cancel)=>{if(cancel){ops.push('thrown away');return}return new Uint8Array(100)}}}")
    p.evaluate("""()=>{const c=Courses.bundled('chance'),t=c.areas[0].lessons[0];
      Courses.update('chance',x=>({...x,done:[t.id]}));App.go('teach',{course:'chance',path:c.areas[0].source})}""")
    speak = p.locator("#teach button[title='Speak your answer']")
    speak.click()
    # Nothing is recorded until it can be written down.
    p.wait_for_selector("#teach .notice:has-text('speech model')")
    assert "voiceReady" in p.evaluate("ops") and "start" not in p.evaluate("ops"), p.evaluate("ops")
    assert p.locator("#teach .speechModel").count() == 4
    p.click("#teach button[aria-label='Download Base']")
    p.wait_for_function("document.querySelector('#teach progress')?.value > 1e7")
    assert p.is_disabled("#teach button[aria-label='Download Small']")
    p.evaluate("disk.end()")
    p.wait_for_selector("#teach .notice:has-text('Ready')")
    p.evaluate("broken=true")
    speak.click()
    p.wait_for_selector("#teach button:has-text('Listening')")
    assert p.is_hidden("#teach .notice")
    speak.click()
    # A failure does not lose what was said.
    p.wait_for_selector("#teach .notice:has-text('Your recording is still here')")
    p.evaluate("broken=false")
    p.click("#teach .notice button:text-is('Try again')")
    p.wait_for_function("document.querySelector('#teach textarea').value==='Because the goal was met.'")
    assert p.evaluate("ops.filter(x=>x==='start').length") == 1
    # The question helps the model with names and terms.
    [heard] = p.evaluate("sent.slice(-1)")
    assert heard["model"] == "base" and len(heard["prompt"]) > 20, heard
    # Once, whoever uses a small model hears that there are larger ones.
    p.wait_for_selector("#teach .notice:has-text('Did it mishear you?')")
    speak.click()
    p.wait_for_selector("#teach button:has-text('Listening')")
    speak.click()
    p.wait_for_function("sent.length===3 && !document.querySelector('#teach button[title=\"Speak your answer\"]').disabled")
    assert p.is_hidden("#teach .notice")


def asking(p):
    # Pip's chat listens too, and tells the model what the lesson is about.
    p.evaluate("()=>{const c=Courses.bundled('chance');App.go('lesson',{course:'chance',lesson:c.areas[0].lessons[0].id})}")
    p.evaluate("Pip.open()")
    talk = "#dock button[title='Speak your question']"
    field = p.locator("#askForm textarea")
    field.fill("Tell me:")
    p.click(talk)
    p.wait_for_selector("#dock .hearing:has-text('Listening')")
    if os.environ.get("SHOTS"):
        p.screenshot(path=os.environ["SHOTS"] + "/ask.png")
    p.click(talk)
    p.wait_for_function("document.querySelector('#askForm textarea').value==='Tell me: Because the goal was met.'")
    assert p.is_hidden("#dock .hearing") and p.evaluate("sent.at(-1).prompt.includes(Courses.bundled('chance').areas[0].lessons[0].name)")
    # Whoever sends while speaking sends what was said as well.
    assert p.locator("#talk .me").count() == 0
    field.fill("")
    p.click(talk)
    p.wait_for_selector("#dock .hearing:has-text('Listening')")
    p.click("#askForm .primary")
    p.wait_for_selector("#talk .me:has-text('Because the goal was met.')")
    # If it cannot be written down, nothing is sent and the recording is kept.
    p.evaluate("broken=true")
    p.click(talk)
    p.wait_for_selector("#dock .hearing:has-text('Listening')")
    p.click("#askForm .primary")
    p.wait_for_selector("#dock .notice:has-text('Your recording is still here')")
    assert p.locator("#talk .me").count() == 1
    p.evaluate("broken=false")
    # Closing Pip or leaving the page ends the recording, and nothing of it is used.
    n = p.evaluate("sent.length")
    p.click(talk)
    p.wait_for_selector("#dock .hearing:has-text('Listening')")
    p.click("#closePip")
    p.wait_for_function("ops.at(-1)==='thrown away'")
    p.evaluate("()=>{const c=Courses.bundled('chance');App.go('teach',{course:'chance',path:c.areas[0].source})}")
    p.click("#teach button[title='Speak your answer']")
    p.wait_for_selector("#teach button:has-text('Listening')")
    p.evaluate("App.go('today')")
    p.wait_for_function("ops.filter((x)=>x==='thrown away').length===2")
    assert p.evaluate("sent.length") == n


def answering(p):
    # Whoever compares their answer while they speak is not judged on an empty one.
    p.evaluate("""()=>{const c=structuredClone(Courses.bundled('chance')),t=c.areas[0].lessons[0];
      const ask=(prompt)=>({type:'check',kind:'explain',prompt,answer:'Because.',points:['why'],why:'So.'});
      t.steps=[ask('Why one?'),{type:'text',text:'Done.'}];t.cards=[];
      Courses.add({id:'v',name:'V',pages:[],done:[],areas:[{...c.areas[0],lessons:[{...t,id:'v1'}]}]});App.go('lesson',{course:'v',lesson:'v1',fresh:true})}""")
    speak, area = p.locator("#lesson button[title='Speak your answer']"), p.locator("#lesson .check textarea")
    listen = lambda: (speak.click(), p.wait_for_selector("#lesson button:has-text('Listening')"))
    # It cannot be written down, or there was nothing to hear: the question stays open.
    p.evaluate("broken=true")
    listen()
    p.click("#deck button.primary")
    p.wait_for_selector("#lesson .notice:has-text('Your recording is still here')")
    assert area.is_enabled()
    p.evaluate("broken=false;silent=true")
    listen()
    p.click("#deck button.primary")
    p.wait_for_selector("#lesson .notice:has-text('I did not understand anything')")
    assert area.is_enabled() and area.input_value() == ""
    # Also with the keyboard, and while it is still being written down.
    p.evaluate("silent=false;held=true")
    listen()
    p.click("#deck button.primary")
    p.wait_for_selector("#lesson button:has-text('Writing it down')")
    p.click("#deck button.primary")
    assert area.is_enabled()
    p.evaluate("held=false")
    p.wait_for_function("document.querySelector('#lesson .check textarea').disabled")
    assert area.input_value() == "Because the goal was met."


def choosing(p, shot):
    # The settings: a larger model, a stopped download, a file of one's own.
    p.click("#gear")
    p.click("#tutorSettings")
    row = lambda name: p.locator(f"#localSetup .speechModel:has(strong:text-is('{name}'))")
    assert row("Base").locator("input").is_checked()
    row("Large Turbo").locator("button").click()
    p.wait_for_selector("#localSetup progress")
    if shot:
        p.locator("#localSetup").scroll_into_view_if_needed()
        p.wait_for_timeout(300)
        p.screenshot(path=shot)
    row("Large Turbo").locator("button:text-is('Stop')").click()
    p.wait_for_selector("#localSetup button[aria-label='Download Large Turbo']")
    assert p.locator("#localSetup .notice").count() == 0
    row("Small").locator("button").click()
    p.wait_for_selector("#localSetup progress")
    # The page may close in between. The download goes on, and the list knows it.
    p.click("#applySettings")
    p.click("#gear")
    p.click("#tutorSettings")
    p.wait_for_selector("#localSetup progress")
    p.evaluate("disk.end()")
    p.wait_for_function("document.querySelectorAll('#localSetup input[type=radio]').length===2")
    assert row("Small").locator("input").is_checked()
    path = p.locator("#localSetup .speechOwn input")
    for wrong, why in (("/models/none.bin", "There is no file at this path."), ("/models/other.bin", "This is not a Whisper model")):
        path.fill(wrong)
        path.press("Enter")
        p.wait_for_selector(f"#localSetup .notice:has-text('{why}')")
        assert row("Small").locator("input").is_checked() and path.input_value() == wrong
    path.fill("/models/large.bin")
    path.press("Enter")
    p.wait_for_selector("#localSetup:has-text('Your own model is in use')")
    assert p.evaluate("courseTutor.speech().config.path") == "/models/large.bin"
    row("Base").locator("input").check()
    p.wait_for_function("courseTutor.speech().config.model==='base'")
    row("Base").locator("button").click()
    p.wait_for_function("courseTutor.speech().config.model===''")
    # Without a choice, the largest one on the device listens.
    assert row("Small").locator("input").is_checked() and p.evaluate("disk.here") == ["small"]
    p.click("#applySettings")


def cheering(p, moves):
    # A recall with one question, answered right at the first try.
    p.evaluate("""()=>{const c=structuredClone(Courses.bundled('chance')),t=c.areas[0].lessons[0];
      t.steps=[{type:'text',text:'One and one is two.'},{type:'check',kind:'number',prompt:'One and one?',answer:2,tolerance:0,why:'Two.'}];t.cards=[];
      Courses.add({id:'x',name:'X',pages:[],done:[],areas:[{...c.areas[0],lessons:[{...t,id:'x1'}]}]});App.go('lesson',{course:'x',lesson:'x1'})}""")
    p.click("#deck button.primary")
    p.fill("#lesson .check input", "2")
    p.keyboard.press("Enter")
    p.wait_for_selector("#lesson .check.won .feedback.right")
    assert (p.locator(".cheer i").count() > 0) == moves
    if os.environ.get("SHOT") and moves:
        p.wait_for_timeout(220)
        p.screenshot(path=os.environ["SHOT"])
    # It clears itself away.
    p.wait_for_function("!document.querySelector('.cheer')")


for motion in ("no-preference", "reduce"):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        p = browser.new_page(viewport={"width": 900, "height": 844}, reduced_motion=motion, color_scheme="dark")
        p.set_default_timeout(30000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.add_init_script(APP)
        p.goto(f"http://127.0.0.1:{server.server_port}/")
        shelf.examples(p)
        p.wait_for_timeout(300)
        speaking(p)
        asking(p)
        answering(p)
        choosing(p, motion == "reduce" and os.environ.get("SHOTS") and os.environ["SHOTS"] + "/speech.png")
        cheering(p, motion != "reduce")
        assert not errors, errors
        browser.close()
print("Voice and cheer passed")
