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


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=Path(__file__).parent / "ui"))
Thread(target=server.serve_forever, daemon=True).start()
APP = """(()=>{
  window.ops=[];window.lack='model';window.broken=false;
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:null,codex:null};
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    if(cmd!=='studio')return null;
    const op=data.request.op;ops.push(op);
    if(op==='voiceReady')return lack;
    if(op==='download'){lack='ready';return 'Whisper Tiny installed'}
    if(op==='voice'){if(broken)throw 'Server gone.';return ' Because the goal was met. '}
    return null}}};
})()"""


def speaking(p):
    p.evaluate("()=>{voiceIO.start=async()=>{ops.push('start');return async()=>new Uint8Array(100)}}")
    p.evaluate("""()=>{const c=Courses.bundled('chance'),t=c.areas[0].lessons[0];
      Courses.update('chance',x=>({...x,done:[t.id]}));App.go('teach',{course:'chance',path:c.areas[0].source})}""")
    speak = p.locator("#teach button[title='Speak your answer']")
    speak.click()
    # Nothing is recorded until it can be written down.
    p.wait_for_selector("#teach .notice:has-text('speech model')")
    assert "voiceReady" in p.evaluate("ops") and "start" not in p.evaluate("ops"), p.evaluate("ops")
    p.click("#teach .notice button:has-text('Download it')")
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
    assert p.is_hidden("#teach .notice") and p.evaluate("ops.filter(x=>x==='start').length") == 1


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
        p.set_default_timeout(5000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.add_init_script(APP)
        p.goto(f"http://127.0.0.1:{server.server_port}/")
        shelf.examples(p)
        p.wait_for_timeout(300)
        speaking(p)
        cheering(p, motion != "reduce")
        assert not errors, errors
        browser.close()
print("Voice and cheer passed")
