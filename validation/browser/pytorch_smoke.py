"""PyTorch on this computer: the setup with its steps, lessons and notebooks that use it, and removing it.
The page talks to the real core/src/kernel.py, only the installer and the package itself are stand-ins."""
import english
import json
import shutil
import socket
import subprocess
import sys
import tempfile
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parents[2]


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    # Every call has its own thread, so a stop arrives while Python is busy.
    def do_POST(self):
        reply = json.dumps(kernel(**json.loads(self.rfile.read(int(self.headers["Content-Length"])))))
        self.send_response(200)
        self.end_headers()
        self.wfile.write(reply.encode())


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=ROOT / "ui"))
Thread(target=server.serve_forever, daemon=True).start()
SETUP = """(()=>{
  if(window.origin==='null')return;
  window.TASK={type:'check',kind:'code',prompt:'Write `double(x)` for a tensor.',uses:['torch'],
    starter:'import torch\\n\\ndef double(x):\\n    ...',solution:'import torch\\n\\ndef double(x):\\n    return x * 2',
    tests:[{call:'double(torch.tensor([1.0, 2.0]))',want:'[2.0, 4.0001]'}],why:'Tensors multiply every number.',hint:'Use *.'};
  window.STEPS=[TASK,{type:'text',text:'Tensors are fast.'},{type:'check',kind:'explain',prompt:'What is a tensor?',answer:'A grid of numbers.',points:['numbers in a grid']}];
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  window.python={supported:true,ready:false};window.calls=[];window.finish=null;window.asked=[];
  const READY={supported:true,ready:true,fenced:true,torch:'2.9.1',device:'cpu',mb:1505};
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='tutor'){asked.push(data.request);return {answer:JSON.stringify(reply(data.request)),data:reply(data.request),usage:{input:1,output:1}}}
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    if(cmd==='tutor_cancel')return window.finish?.('cancelled');
    if(cmd!=='python_local')return null;
    const {op,id,code}=data.request;calls.push(op);
    if(op==='look')return python;
    if(op==='remove')return python={supported:true,ready:false};
    if(op==='install'){
      const say=(e)=>data.onEvent.onmessage(e);
      say({step:'tool'});say({step:'python'});say({step:'packages',mb:0});say({step:'packages',mb:430});
      const how=await new Promise(r=>window.finish=r);
      if(how==='cancelled')throw {code:'cancelled',message:'Stopped.'};
      if(how==='offline')throw {code:'offline',message:'PyTorch could not be loaded.'};
      say({step:'check'});return python={...READY,...how}}
    const r=await (await fetch('/kernel',{method:'POST',body:JSON.stringify({op,name:id,code:code||''})})).json();
    if(r.stopped)throw {code:'stopped',message:'Python stopped.'};
    return r}}};
})()"""
COURSE = """() => { const c = structuredClone(Courses.bundled('chance')), t = c.areas[0].lessons[0];
  Courses.add({ id: 'x', name: 'X', pages: [], done: [], areas: [{ ...c.areas[0], lessons: [{ ...t, id: 'x1', name: 'Tensors', steps: STEPS, cards: [] }] }] }) }"""
LESSON = "App.go('lesson', { course: 'x', lesson: 'x1', fresh: true })"
PLAN = """(r) => ({ name: 'Tiny networks', about: 'You train a network.', addons: ['pytorch', 'unknown'], paths: [{ name: 'Start', intro: 'Why?', biome: 'alpine',
  lessons: ['One', 'Two', 'Three'].map((name) => ({ name, can: 'train ' + name, needs: [] })) }] })"""
# Something with tolist() that rounds like a tensor. Enough to see that the page asks the right Python.
STAND_IN = """
import sys, types
class Tensor:
    def __init__(self, v): self.v = [float(x) for x in v]
    def __mul__(self, n): return Tensor(x * n for x in self.v)
    def tolist(self): return self.v
torch = types.ModuleType("torch")
torch.tensor = Tensor
sys.modules["torch"] = torch
"""
running, fences, folder = {}, [], Path(tempfile.mkdtemp())


def kernel(op, name, code):
    if op == "start":
        work = Path(tempfile.mkdtemp(dir=folder))
        (folder / "fence-read").write_text("closed")
        door = socket.create_server(("127.0.0.1", 0))
        places = ["/usr", "/lib", "/lib64", "/nix/store", "/etc/ld.so.cache", "/proc/self", "/sys/devices/system", sys.base_prefix]
        setup = {"landlock": sys.platform == "linux", "read": places, "write": [str(work), "/dev/null"], "work": str(work),
                 "outside": str(folder), "port": door.getsockname()[1]}
        running[name] = p = subprocess.Popen([sys.executable, "-I", "-c", (ROOT / "core/src/kernel.py").read_text(), json.dumps(setup)],
                                             stdin=subprocess.PIPE, stdout=subprocess.PIPE, env={"HOME": str(work)})
        hello = json.loads(p.stdout.readline())
        door.close()
        # Old kernels and other systems have none here. The app then says so.
        fences.extend([True] if hello["fenced"] else [])
        kernel("execute", name, STAND_IN)
        return hello
    p = running.get(name)
    if op == "stop":
        if p:
            p.kill()
            p.wait()
            running.pop(name)
        return {}
    try:
        p.stdin.write(json.dumps({"code": code}).encode() + b"\n")
        p.stdin.flush()
        return json.loads(p.stdout.readline())
    except (AttributeError, OSError, ValueError):
        return {"stopped": True}


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    p = browser.new_context(reduced_motion="reduce", viewport={"width": 1000, "height": 900}).new_page()
    p.set_default_timeout(30000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.add_init_script(SETUP)
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    p.wait_for_function("!!window.codeEditor")
    p.evaluate("CodeTask.looked")
    p.evaluate(COURSE)
    assert p.evaluate("[CodeTask.packages(), CodeTask.possible(TASK), Plugins.get('pytorch').state()]") == [[], False, "off"]

    # A lesson that needs it says so and offers the setup.
    p.evaluate(LESSON)
    assert "needs torch" in p.inner_text("#lesson")
    p.click("#lesson >> text=Set up PyTorch")
    text = p.inner_text("#pytorch")
    assert "own Python" in text and "350 MB" in text and "cannot use the internet or read your files" in text, text
    # Where no fence is possible the page does not promise one.
    p.evaluate("(async () => { python.fenced = false; await LocalPython.open(); python.fenced = undefined })()")
    assert "cannot shield" in p.inner_text("#pytorch")
    p.evaluate("LocalPython.open()")
    # The steps, then stopped, offline, and at last ready.
    p.click("text=Set it up")
    p.wait_for_selector('.setupSteps [data-state="now"]:has-text("Load PyTorch")')
    assert "430 MB" in p.inner_text(".setupSteps") and p.locator('.setupSteps [data-state="done"]').count() == 2
    p.click("#pytorch >> text=Stop")
    p.wait_for_selector("text=Set it up")
    assert not p.locator("#pytorch .notice").count()
    p.click("text=Set it up")
    p.wait_for_selector("text=430 MB")
    p.evaluate("finish('offline')")
    p.wait_for_selector("#pytorch .notice")
    assert "could not be loaded" in p.inner_text("#pytorch .notice")
    p.click("text=Try again")
    p.wait_for_selector("text=430 MB")
    # It goes on while the page is closed.
    p.click("text=Go on learning meanwhile")
    p.evaluate("finish({})")
    p.wait_for_selector("text=PyTorch is ready.")
    assert "torch" in p.evaluate("CodeTask.packages()") and "torch" in p.evaluate("CodeTask.runs()")

    # The task runs there, behind the fence, and a tensor equals a list.
    assert p.evaluate("CodeTask.where(TASK)") == "local"
    assert p.evaluate("CodeTask.verify(TASK)") == []
    assert "but the test wants" in p.evaluate("CodeTask.verify({ ...TASK, solution: TASK.solution.replace('2', '3') })")[0]
    p.evaluate("App.go('today')")
    p.wait_for_function("calls.at(-1) === 'stop'")
    p.evaluate(LESSON)
    p.click(".codeTask .cm-content")
    p.keyboard.press("ControlOrMeta+a")
    p.keyboard.insert_text(p.evaluate("TASK.solution"))
    p.keyboard.press("Shift+Enter")
    p.wait_for_selector("#lesson .feedback.right")

    # A notebook can use it as well. The fence keeps the rest of the computer away.
    p.evaluate("openPythonNotebook(Courses.get('x').areas[0].lessons[0], 'x')")
    assert p.locator("#labPython option").count() == 2
    p.select_option("#labPython", "local")
    cell = p.locator("#labCells section:has(.cm-editor)").first
    assert "double(torch.tensor" in cell.inner_text(), cell.inner_text()

    def run(code):
        cell.locator(".cm-content").click()
        p.keyboard.press("ControlOrMeta+a")
        p.keyboard.insert_text(code)
        cell.locator(".run").click()
        p.wait_for_function("!/Running|Starting/.test(document.querySelector('#labStatus').textContent)")
        return cell.locator("pre").inner_text()

    assert run("import torch\ntorch.tensor([1]).tolist()") == "[1.0]\n"
    assert "line 1" in run("1/0") and "ZeroDivisionError" in run("1/0")
    if fences:
        assert all(fences) and sys.platform == "linux", fences
        assert "PermissionError" in run(f"open({str(ROOT / 'README.md')!r}).read()")
        assert "Operation not permitted" in run("import socket\nsocket.socket()")
    # An endless loop ends with the button.
    cell.locator(".cm-content").click()
    p.keyboard.press("ControlOrMeta+a")
    p.keyboard.insert_text("while True: pass")
    cell.locator(".run").click()
    p.click("#stopLab")
    assert "4\n" == run("2 + 2")
    p.click("#leaveLab")
    assert not errors, errors

    # Without a fence a lesson never uses it, only a notebook where somebody presses Run.
    p.evaluate("(async () => { python = { ...python, fenced: false }; await LocalPython.open() })()")
    assert "cannot shield your files" in p.inner_text("#pytorch")
    assert p.evaluate("[CodeTask.packages(), CodeTask.possible(TASK)]") == [[], False]
    # Removing asks first.
    p.once("dialog", lambda d: d.dismiss())
    p.click("text=Remove it (1.5 GB)")
    assert "remove" not in p.evaluate("calls")
    p.once("dialog", lambda d: d.accept())
    p.click("text=Remove it (1.5 GB)")
    p.wait_for_selector("text=Set it up")
    p.click("#pytorch [aria-label=Close]")
    # No course needs it yet, so it stands in the settings without a word about courses.
    p.click("#gear")
    p.click("#addonSettings")
    text = p.inner_text("#addons")
    assert "PyTorch" in text and "Rust" in text and "For your courses" not in text and not p.locator("#addons .primary").count(), text
    p.click("#addons [aria-label='Set up PyTorch']")
    assert "Set it up" in p.inner_text("#pytorch")
    p.click("#pytorch [aria-label=Close]")
    p.click("#addons [aria-label=Close]")
    p.wait_for_function("document.activeElement.id === 'gear'")

    # A plan about neural networks offers it, and is made as if it were there.
    planned = lambda: [json.loads(x.split("\n")[1]) for x in p.evaluate("asked.filter((r) => r.system.startsWith('You plan')).map((r) => r.prompt)")]

    def plan():
        p.evaluate("App.go('create', { goal: 'Build a tiny neural network' })")
        p.click("#create button.primary")

    p.evaluate("window.reply = " + PLAN)
    plan()
    p.wait_for_selector(".addonOffer")
    first = planned()[0]
    assert "torch" not in first["can_run"] and [x["id"] for x in first["addons"]] == ["pytorch", "rust"] and "neural networks" in first["addons"][0]["if"], first
    # The first lesson waits for the answer, because it depends on it.
    assert p.locator(".addonOffer").count() == 1 and "Add PyTorch?" in p.inner_text(".addonOffer") and p.evaluate("asked.filter((r) => !r.system.startsWith('Somebody wants to learn')).length") == 1
    p.click(".addonOffer >> text=Set up PyTorch")
    p.click("text=Set it up")
    p.wait_for_selector("text=430 MB")
    p.click("text=Go on learning meanwhile")
    p.wait_for_selector(".addonOffer >> text=Show the setup")
    p.evaluate("finish({})")
    p.wait_for_selector("text=PyTorch is ready. The lessons use it.")
    p.wait_for_function("asked.some((r) => r.system.startsWith('You write lessons'))")
    lesson = p.evaluate("asked.find((r) => r.system.startsWith('You write lessons'))")
    assert "torch" in json.loads(lesson["prompt"].split("\n")[1])["packages"] and "With torch use small tensors" in lesson["system"] and "edition 2021" not in lesson["system"]
    p.click("#outline >> text=Start learning")
    p.wait_for_selector("#lesson:not([hidden])")
    assert p.evaluate("Courses.all().find((c) => c.name === 'Tiny networks').plan.addons") == ["pytorch"]
    # On a device without it, the settings name the course that wants it.
    p.evaluate("(async () => { python = { supported: true, ready: false }; await LocalPython.open() })()")
    p.click("#pytorch [aria-label=Close]")
    p.click("#gear")
    p.click("#addonSettings")
    assert "For “Tiny networks”" in p.inner_text("#addons li >> nth=0") and p.locator("#addons .primary").count() == 1
    p.click("#addons [aria-label=Close]")
    # Without it there is another plan, and nobody is asked again.
    p.evaluate("asked.length = 0; window.reply = (r) => ({ ...(%s)(r), addons: r.prompt.includes('Plan the course without it') ? [] : ['pytorch'] }); 0" % PLAN)
    plan()
    p.click(".addonOffer >> text=Not now")
    assert "plain Python" in p.inner_text(".addonOffer")
    p.click("text=Plan again without PyTorch")
    p.wait_for_function("asked.filter((r) => r.system.startsWith('You plan')).length === 2")
    assert "PyTorch is not there" in planned()[1]["change_this_about_the_plan"]
    p.wait_for_selector("#outline >> text=Start learning")
    assert not p.locator(".addonOffer").count()
    # Somebody with another subject never hears of any of this.
    p.evaluate("window.reply = () => ({ name: 'Product management', about: 'You decide what to build.', paths: [{ name: 'Start', intro: 'Why?', biome: 'alpine', lessons: [1, 2].map((n) => ({ name: 'Step ' + n, can: 'decide ' + n, needs: [] })) }] })")
    p.evaluate("App.go('create', { goal: 'Become a product manager' })")
    p.click("#create button.primary")
    p.wait_for_selector("#outline >> text=Start learning")
    assert not p.locator(".addonOffer").count() and "torch" not in p.inner_text("#create").lower()
    assert not errors, errors
    browser.close()
for process in running.values():
    process.kill()
shutil.rmtree(folder)
print("PyTorch setup passed")
