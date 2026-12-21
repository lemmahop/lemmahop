"""A mixed project folder goes through discovery, refinement and two course drafts offline."""
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from pathlib import Path
import tempfile, shutil, json
from playwright.sync_api import sync_playwright

server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    root = Path(tmp)/"example"
    for name, text in {
        "README.md": "The router forwards each request to the storage service.",
        "src/main.rs": "use storage::save;\nfn main() { save(); }",
        "src/storage.rs": "pub fn save() { /* persist to disk */ }",
        "src/.env": "OMIT",
        ".git/config": "OMIT",
        "config.yaml": "password: OMIT_this_value",
        "dist/app.js":"OMIT",
        "image.bin":"\x00OMIT",
        "data.ipynb":json.dumps({"cells":[{"cell_type":"markdown","source":["Storage lab"],"outputs":["OMIT"]}]}),
        "other.txt":"UNSELECTED",
    }.items():
        file=root/name
        file.parent.mkdir(exist_ok=True,parents=True)
        file.write_text(text)
    browser=pw.chromium.launch(executable_path=shutil.which("chromium"))
    p=browser.new_page(viewport={"width":390,"height":844})
    errors=[]
    p.on("pageerror",lambda e: errors.append(str(e)))
    p.set_default_timeout(6000)
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    p.evaluate("""()=>{
      window.calls=[];
      courseTutor.sender=()=>async prompt=>{
        calls.push(prompt);
        const data=JSON.parse(prompt.split('\\n').at(-1));
        if(data.files){
          return JSON.stringify({courses:[
            {name:"Architecture",goal:"Trace requests through the router",files:[1,2]},
            {name:"Storage",goal:"Explain a write to disk",files:[1,3]}
          ],question:"Which part should we trace?"})
        }
        if(prompt.startsWith("Act as a teaching reviewer"))return '{"findings":[]}';
        if(data.paths)return '{"findings":[]}';
        if(!data.path)return JSON.stringify({paths:[{name:"First trace",concepts:["Request flow"]}]});
        if(!data.material[0][1].includes("README.md")||!data.profile.goal)throw Error("Lost file or goal");
        const t={intro:"Follow a save request.",explanation:"The router forwards it to storage.",
          example:"Start at the router and find the call to save.",
          question:"Which service gets the request?",choices:["Storage","Logging","Search"],correct:0,
          why:"The router calls storage.",hint:"Look for save.",recall:"What follows the router?",answer:"Storage"};
        return JSON.stringify({version:1,name:data.path.name,intro:"Follow a request",lessons:[{
          ...t,name:"Request flow",passage:1,evidence:"The router forwards each request to the storage service.",
          refresher:{term:"Router",meaning:"Selects the handler"},diagram:["Router","Service"]
        }]})
      }
    }""")
    p.click("#learnFolder")
    p.set_input_files("#folderPicker",root)
    p.wait_for_selector("#folderSelection")
    assert p.evaluate("calls.length")==0
    assert "OMIT" not in p.text_content("#folderPreview")
    assert "Storage lab" in p.text_content("#folderPreview")
    p.click("#folderDetails summary")
    p.get_by_label("other.txt").uncheck()
    p.click("#folderDetails summary")
    p.click("#askFolder")
    p.wait_for_selector("#ideas label")
    assert p.eval_on_selector("#discoverFolder","d=>d.scrollWidth<=d.clientWidth")
    p.fill("#focusAnswer","Focus on storage")
    p.click("#askFolder")
    p.wait_for_function("calls.length===2")
    assert "Focus on storage" in p.evaluate("calls[1]")
    p.locator("#ideas input").last.check()
    p.click("#createIdeas")
    p.wait_for_function("courseMap.current()?.areas?.length===1 && outbox.hidden")
    assert not p.is_visible("#library")
    assert "README.md" in p.evaluate("JSON.stringify(courseMap.current().areas)")
    assert not p.evaluate("calls.some(s=>s.includes('OMIT')||s.includes('UNSELECTED'))")
    assert p.evaluate("calls.length")==10
    p.reload()
    for name in ("Architecture","Storage"):
        p.locator(".enterCourse").filter(has_text=name).click()
        assert p.locator(".stop").count()==1
        p.click("#openLibrary")
        p.click("#items button:first-child")
        assert "router forwards" in p.input_value("#content")
        p.click("#leave")
        p.click("#home")
    assert not errors,errors
    browser.close()
    print("Folder filtering, refinement, two automatic courses and reloading passed")
