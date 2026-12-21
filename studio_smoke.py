"""Offline studio workflow. All external service calls are intercepted."""
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
import base64
import json
import shutil
from playwright.sync_api import sync_playwright

server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
calls = []
errors = []


def service(route):
    req = route.request
    if req.method == 'OPTIONS':
        return route.fulfill(status=204, headers={'access-control-allow-origin': '*',
                            'access-control-allow-headers': '*'})
    calls.append(req.url)
    if req.url.endswith('/inference'):
        assert b'RIFF' in req.post_data_buffer and b'voice.wav' in req.post_data_buffer
        result = {'text': 'A larger neighborhood changes the vote.'}
    elif req.url.endswith('/audio/transcriptions'):
        assert req.headers['authorization'] == 'Bearer test-secret'
        wav = base64.b64decode(req.post_data_json['input_audio']['data'])
        assert wav[:4] == b'RIFF' and int.from_bytes(wav[24:28], 'little') == 16000
        result = {'text': 'More neighbors.'}
    else:
        content = req.post_data_json['messages'][0]['content']
        answer = {'feedback': 'Good reasoning.', 'question': 'What happens at $k=3$?', 'correct': True}
        if isinstance(content, list):
            assert content[1]['image_url']['url'].startswith('data:image/png;base64,')
            answer.update(paths=[[[10, 20], [30, 50], [50, 20]]], point=[20, 45])
        elif "Summarize this section" in content:
            answer="end of lecture" if "TAILMARK" in content else "start of lecture"
        elif "independent curriculum reviewer" in content:
            data=json.loads(content.splitlines()[-1])
            assert data["paths"]
            answer={"findings":["Check the order of the concepts."]}
        elif "Identify every important concept" in content:
            data=json.loads(content.splitlines()[-1])
            answer={"paths": [{"name":"Evidence trail","concepts":["Evidence","Likelihood"]}] if "article" in data["material"] else [{"name":"Bayes grove","concepts":["Prior","Posterior","Decision"]},{"name":"Second path","concepts":["Odds"]}]}
        elif "Create a new lecture area" in content:
            data=json.loads(content.splitlines()[-1])
            related="article" in data["material"]
            curiosity="Expand on the learner" in content
            if curiosity:
                assert "calibration" in data["material"]
            elif related:
                assert "Prior" in data["earlierTopics"]
            else:
                assert "end of lecture" in data["material"] and "start of lecture" in data["material"]
            names=["Evidence", "Likelihood"] if related else ["Prior","Posterior","Decision"]
            if curiosity:
                names=["Calibration","Reliability"]
            answer={"name":"Evidence trail" if related else "Bayes grove","landmark":"spring" if related else "grove","buildsOn":"Prior" if related else "","intro":"How do we learn from evidence?","lessons":[{"name":n,"intro":"Start with a belief.","explanation":"A prior describes beliefs.","example":"Consider $P(Y)$.", "question":"Explain "+n+"."} for n in names]}
            if not curiosity and data["path"]["name"]=="Second path":
                assert "Decision" in data["earlierTopics"]
                answer.update(name="Second path",lessons=[dict(answer["lessons"][0],name="Odds")])
            if curiosity:
                answer.update(name="Calibration ridge",animal="fox",landmark="observatory")
        elif 'prerequisite order' in content:
            answer.update(topics=[{'label': 'Prior', 'question': 'What is a prior?'}])
        elif 'experiment' in content:
            answer.update(plot={'kind': 'gaussian', 'title': 'Bell curve'})
        result = {'usage':{'prompt_tokens':120,'completion_tokens':30,'cost':0.002},'choices': [{'message': {'content': json.dumps(answer)}}]}
    route.fulfill(json=result, headers={'access-control-allow-origin': '*'})


def lab(p):
    p.click(".enterCourse")
    p.click(".stop:first-child")
    assert p.is_visible("#lesson") and not p.is_visible("#prompt")
    p.click("#practice")


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"), args=[
        '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
    p = browser.new_page(viewport={'width': 820, 'height': 1080}, has_touch=True)
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.route('https://openrouter.ai/**', service)
    p.route('http://127.0.0.1:8080/**', service)
    p.set_default_timeout(5000)
    p.goto(f'http://127.0.0.1:{server.server_port}/')
    lab(p)
    p.click('#startStudio')
    p.wait_for_selector('upmade-engine[data-ready=yes]')
    p.click('#record')
    p.wait_for_function("document.querySelector('#statusLine').innerText.includes('Listening')")
    box = p.locator('#paper').bounding_box()
    x, y = box['x'] + 50, box['y'] + 75
    p.mouse.move(x, y)
    p.mouse.down()
    p.mouse.move(x + 120, y + 100, steps=20)
    p.mouse.up()
    p.wait_for_timeout(450)
    p.click('#record')
    p.wait_for_function("document.querySelector('#draft').value.includes('vote')")
    assert len(calls) == 1
    p.get_by_text('Save and restore editable boards').click()
    p.click('#saveBoard')
    p.wait_for_function("courseMap.current()?.boardCopy?.objects.length")
    p.click('#loadBoard')
    p.wait_for_function("document.querySelector('#statusLine').innerText.includes('Saved objects added') || document.querySelector('#statusLine').innerText.includes('restored')")
    p.click('#saveAnswer')
    p.click('#snapshot')
    p.wait_for_function("document.querySelector('#notes textarea').value.includes('local://')")
    p.click('#polish')
    p.click('#acceptArt')
    p.wait_for_function("document.querySelector('#statusLine').innerText.includes('separate drawing')")
    p.check('#shareInk')
    p.click('#submitAnswer')
    p.wait_for_selector('#tutorText:text("Good reasoning.")')
    assert p.inner_text('#tutorText') == 'Good reasoning.'
    assert p.evaluate("JSON.parse(localStorage['iris-v1']).reviews[0].level") == 1
    p.click('#lab')
    p.wait_for_selector('#labGraph')
    p.click('#returnStep')
    assert 'predicted species' not in p.inner_text('#question')
    p.click('#options')
    p.select_option('#speech', 'router')
    p.fill('#speechKey', 'test-secret')
    p.click('#applySettings')
    assert not p.evaluate("JSON.stringify(localStorage).includes('test-secret')")
    p.click('#done')
    p.keyboard.down('v')
    p.wait_for_function("document.querySelector('#statusLine').innerText.includes('Listening')")
    p.wait_for_timeout(500)
    p.keyboard.up('v')
    p.wait_for_function("document.querySelector('#draft').value.includes('More neighbors')")
    before = len(calls)
    p.click('#record')
    p.click('#cancelVoice')
    p.wait_for_timeout(400)
    assert len(calls) == before
    p.reload()
    lab(p)
    p.click('#startStudio')
    p.wait_for_selector('upmade-engine[data-ready=yes]')
    p.wait_for_function("async()=>await document.querySelector('upmade-engine').getObjectsTotalCount()>=2")
    p.click('#review')
    assert 'predicted species' in p.inner_text('#question')
    p.set_viewport_size({'width': 390, 'height': 844})
    assert p.evaluate("document.querySelector('#studio').scrollWidth<=document.querySelector('#studio').clientWidth")
    p.click('#done')
    p.evaluate("window.studyPage('Bayes', 'Prior and posterior')")
    p.click('#generateMap')
    p.click('#trail button')
    assert p.inner_text('#question') == 'What is a prior?'
    p.fill('#draft', 'A belief before evidence')
    p.click('#pin')
    p.wait_for_function('async()=> (await document.querySelector("upmade-engine").getSelectedObjects()).length > 0')
    p.click('#anchor')
    assert 'selected object' in p.inner_text('#statusLine')
    p.click('#done')
    p.click("#home")
    p.click("#newCourse")
    p.fill("#courseName","Statistics")
    p.click("#saveCourse")
    def add_source(title,content):
        p.click("#importMore")
        p.fill("#title",title)
        p.fill("#preview",content)
        p.click("#store")
        p.wait_for_selector("#buildCourse")
    add_source("Lecture slides", "Intro " * 18000 + "TAILMARK")
    assert p.locator(".stop").count()==0
    p.click("#configureTutor")
    p.click("#applySettings")
    p.click("#manualBuild summary")
    p.click("#generate")
    p.wait_for_selector("#pathOutline")
    assert "Check the order" in p.inner_text("#findings")
    p.click("#refineOutline")
    assert p.inner_text("#pathCounts")=="2 paths · 4 concepts"
    p.click("#writePaths")
    p.wait_for_selector("#proposal")
    p.click("#proposal .usageFold summary")
    p.wait_for_function("document.querySelector('#proposal .contextStats').textContent.includes('Whole prompt')")
    assert "of prompt" in p.inner_text("#proposal .usageLabel")
    p.fill("#proposal .usageFold input","128000")
    p.keyboard.press("Tab")
    assert "of context" in p.inner_text("#proposal .usageLabel")
    assert "Input" in p.inner_text("#proposal .runUsage")
    assert "tokens" in p.inner_text("#proposal .runUsage")
    assert "$" in p.inner_text("#proposal .runUsage")
    p.click("#acceptArea")
    p.click("#nextPath")
    assert "Second path" in p.inner_text("#areaInfo")
    assert "Source · Lecture slides" in p.inner_text("#areaInfo")
    assert "From Decision" in p.inner_text("#areaInfo")
    p.click("#prevPath")
    assert p.locator(".stop").count()==3
    assert p.is_disabled(".stop:nth-child(2)")
    p.click(".stop:first-child")
    assert "beliefs" in p.inner_text("#lesson")
    assert p.locator("#lesson .katex").count()==1
    p.click("#practice")
    assert p.inner_text("#question")=="Explain Prior."
    p.fill("#draft","Beliefs before evidence")
    p.click("#submitAnswer")
    p.wait_for_function("!document.querySelectorAll('.stop')[1].disabled")
    p.click("#done")
    assert p.is_enabled(".stop:nth-child(2)")
    add_source("Related article","Extra article on evidence")
    p.click("#manualBuild summary")
    p.click("#generate")
    p.click("#writePaths")
    p.wait_for_selector("#proposal")
    assert p.inner_text("#parentTopic option:checked")=="Prior"
    p.click("#acceptArea")
    assert "From Prior" in p.inner_text("#areaInfo")
    p.click("#areaInfo button:first-of-type")
    assert p.get_attribute(".stop:first-child","data-state")=="2"
    assert "Evidence trail" in p.inner_text("#mapFocus") or "Evidence trail" in p.get_attribute(".stop:first-child","aria-label")
    p.click(".stop:first-child")
    p.click("#branchLesson")
    p.fill("#interest","How does calibration work?")
    p.click("#planBranch")
    p.wait_for_selector("#proposal")
    assert p.inner_text("#parentTopic option:checked")=="Prior"
    p.click("#acceptArea")
    assert "Calibration ridge" in p.inner_text("#areaInfo")
    art=p.inner_html(".landmark")
    p.click(".stop:first-child")
    p.click("#practice")
    p.click("#grow")
    assert "Calibration" in p.inner_text("#fromLesson")
    p.click("#leave")
    p.click("#done")
    p.reload()
    p.click("#cards>div:last-child button:text('Rename')")
    p.fill("#courseName","Probability")
    p.click("#saveCourse")
    p.click(".enterCourse:has-text('Probability')")
    p.click("#overview")
    p.click("#regions button:has-text('Calibration ridge')")
    assert p.inner_html(".landmark")==art
    p.click("#overview")
    p.click("#regions button:has-text('Bayes grove')")
    assert p.is_enabled(".stop:nth-child(2)")
    p.click("#home")
    p.click("#cards>div:last-child button:text('Delete')")
    p.click("#saveCourse")
    assert p.locator(".enterCourse").count()==1
    assert len(p.evaluate("JSON.parse(localStorage['library-v1'])"))==2
    lab(p)
    p.evaluate("irisProgress.scope=()=> 'different account'")
    p.click('#startStudio')
    p.wait_for_selector('upmade-engine[data-ready=yes]')
    assert p.evaluate("document.querySelector('upmade-engine').getObjectsTotalCount()") == 0
    assert not errors, errors
    print('Studio passed', len(calls), 'intercepted requests')
    native=browser.new_page()
    native.add_init_script("""window.__TAURI__={core:{invoke:async (cmd,args)=>{
      if(cmd!=="studio")return null
      const req=args.request
      if(req.op==="cliInfo")return JSON.stringify({label:"Signed in as tutor@example.org",models:["sample","alternative"],limits:[{used:25,minutes:300}]})
      return JSON.stringify({answer:req.model,usage:{input:80,output:20}})
    }}}""")
    native.goto(p.url)
    native.click("#gear")
    native.click("#tutorSettings")
    native.wait_for_selector("#cliAccount:has-text('tutor@example.org')")
    assert "25% used" in native.inner_text("#accountQuota")
    native.select_option("#cliChoice","alternative")
    native.click("#applySettings")
    assert native.evaluate("courseTutor.sender()('hello')")=="alternative"
    native.reload()
    native.click("#gear")
    native.click("#tutorSettings")
    native.wait_for_selector("#cliAccount:has-text('tutor@example.org')")
    assert native.input_value("#cliChoice")=="alternative"
    assert "100 tokens" in native.inner_text("#usageTotals")
    native.select_option("#cliChoice","")
    assert native.evaluate("courseTutor.sender()('hello')")==""
    browser.close()
