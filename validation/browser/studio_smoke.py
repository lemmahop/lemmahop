"""Whiteboard, voice, tutor settings and a course from pasted text. All external service calls are intercepted."""
import english
import shelf
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
import base64
import json
import shutil
import time
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{server.server_port}/"
CORS = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}
CHANCES = 'Thinking in chances'


def open_page(pw, setup=None, **options):
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"), args=[
        '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
    p = browser.new_page(reduced_motion='reduce', **options)
    p.set_default_timeout(30000)
    p.errors = []
    p.on('pageerror', lambda e: p.errors.append(str(e)))
    if setup:
        setup(p)
    p.goto(url)
    shelf.examples(p)
    return p


def open_course(p, name):
    p.locator('.courseCard .open').filter(has_text=name).click()
    p.wait_for_selector('#course:not([hidden])')


def lesson_menu(p, item):
    p.get_by_role('button', name='More for this lesson').click()
    p.get_by_role('menuitem', name=item).click()


# --- the whiteboard --------------------------------------------------------------------

def whiteboard():
    calls = []

    def service(route):
        req = route.request
        if req.method == 'OPTIONS':
            return route.fulfill(status=204, headers=CORS)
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
            elif 'prerequisite order' in content:
                answer.update(topics=[{'label': 'Prior', 'question': 'What is a prior?'}])
            elif 'experiment' in content:
                answer.update(plot={'kind': 'gaussian', 'title': 'Bell curve'})
            result = {'usage': {'prompt_tokens': 120, 'completion_tokens': 30, 'cost': 0.002}, 'choices': [{'message': {'content': json.dumps(answer)}}]}
        route.fulfill(json=result, headers=CORS)

    def setup(p):
        p.route('https://openrouter.ai/**', service)
        p.route('http://127.0.0.1:8080/**', service)

    def board(p):
        open_course(p, CHANCES)
        p.get_by_role('button', name='Contents').click()
        p.locator('#sidePanel details > summary').nth(1).click()
        p.locator('#sidePanel .lessonRow').filter(has_text='Predict by comparing').click()
        p.click('#stopCard .primary')
        lesson_menu(p, 'Draw and talk on the whiteboard')
        p.wait_for_selector('#studio[open] upmade-engine[data-ready=yes]')

    with sync_playwright() as pw:
        p = open_page(pw, setup, viewport={'width': 820, 'height': 1080}, has_touch=True)
        board(p)
        assert p.inner_text('#sourceTitle') == 'Predict by comparing'
        first = p.inner_text('#question')
        assert len(first) > 10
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
        p.wait_for_function("document.querySelector('#statusLine').innerText.includes('Saved objects added')")
        p.click('#saveAnswer')
        p.click('#snapshot')
        p.wait_for_function("document.querySelector('#notes textarea').value.includes('local://')")
        assert 'changes the vote' in p.input_value('#notes textarea')
        p.click('#polish')
        p.click('#acceptArt')
        p.wait_for_function("document.querySelector('#statusLine').innerText.includes('separate drawing')")
        p.check('#shareInk')
        p.click('#submitAnswer')
        p.wait_for_selector('#tutorText:text("Good reasoning.")')
        assert p.inner_text('#tutorText') == 'Good reasoning.'
        assert p.evaluate("state.reviews[0].level") == 1
        assert p.evaluate("courseMap.current().evidence['chance-2-1'].some(e=>e.result)"), 'A right answer counts for the lesson'
        assert '150 tokens' in p.inner_text('#lastUsage') and '$0.0020' in p.inner_text('#lastUsage')
        p.click('#lab')
        p.wait_for_selector('#labGraph')
        p.click('#returnStep')
        assert p.inner_text('#question') != first
        p.click('#options')
        p.select_option('#speech', 'router')
        p.fill('#speechKey', 'test-secret')
        p.click('#applySettings')
        assert not p.evaluate("JSON.stringify(localStorage).includes('test-secret')")
        p.click('#done')
        # The key V belongs to the board and does nothing while it is closed.
        p.keyboard.press('v')
        assert not p.is_visible('#studio')
        lesson_menu(p, 'Draw and talk on the whiteboard')
        p.locator('#sourceTitle').click()
        p.keyboard.down('v')
        p.wait_for_function("document.querySelector('#statusLine').innerText.includes('Listening')")
        p.wait_for_timeout(500)
        p.keyboard.up('v')
        p.wait_for_function("document.querySelector('#draft').value.includes('More neighbors')")
        before = len(calls)
        p.click('#record')
        p.click('#cancelVoice')
        p.wait_for_function("document.querySelector('#statusLine').innerText.includes('discarded')")
        assert len(calls) == before
        p.reload()
        board(p)
        p.wait_for_function("async()=>await document.querySelector('upmade-engine').getObjectsTotalCount()>=2")
        p.click('#review')
        assert p.inner_text('#question') == first
        p.set_viewport_size({'width': 390, 'height': 844})
        assert p.evaluate("document.querySelector('#studio').scrollWidth<=document.querySelector('#studio').clientWidth")
        p.click('#done')
        # Topics of a study page, linked to a spot on the board.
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
        # Another account starts with an empty board.
        p.evaluate("Progress.scope=()=>'different account'")
        p.evaluate("window.studyPage('Bayes', 'Prior and posterior')")
        p.wait_for_selector('upmade-engine[data-ready=yes]')
        assert p.evaluate("document.querySelector('upmade-engine').getObjectsTotalCount()") == 0
        assert not p.errors, p.errors
        p.context.browser.close()
    print('Whiteboard, voice, topics and board isolation passed,', len(calls), 'intercepted requests', flush=True)


# --- a course from pasted text ----------------------------------------------------------

def lesson(name):
    return {'concept': name, 'aliases': [], 'refresher': {'term': name, 'meaning': 'An idea'}, 'cue': 'A die', 'cards': [], 'steps': [
        {'type': 'text', 'text': f'Someone rolls a die. {name} describes beliefs, for example $P(Y)$.'},
        {'type': 'check', 'kind': 'choice', 'prompt': 'What describes a belief?', 'correct': 0, 'why': 'It is a probability.',
         'options': [{'text': 'A probability'}, {'text': 'A color', 'why': 'A color says nothing about belief.'}]},
        {'type': 'text', 'text': 'Evidence changes the belief.'},
        {'type': 'check', 'kind': 'number', 'prompt': 'How many beliefs change?', 'answer': 1, 'why': 'Just this one.'},
        {'type': 'check', 'kind': 'explain', 'prompt': f'Explain {name}.', 'answer': 'A belief before evidence.', 'points': ['It is a belief']}]}


def courses():
    calls = []

    def service(route):
        if route.request.method == 'OPTIONS':
            return route.fulfill(status=204, headers=CORS)
        assert route.request.headers['authorization'] == 'Bearer test-secret'
        system, user = [m['content'] for m in route.request.post_data_json['messages']]
        data = json.JSONDecoder().raw_decode(user, user.index('\n{') + 1)[0]
        calls.append((system[:16], user, data))
        if system.startswith('You plan courses'):
            branch = 'Go deeper' in data['goal']
            names = ['Calibration', 'Reliability'] if branch else ['Evidence'] if data.get('already_in_course') else ['Prior', 'Posterior', 'Decision']
            passages = [x['n'] for x in data.get('passages', [])]
            answer = {'name': 'Bayes grove', 'about': 'Update a belief with evidence.', 'gaps': '', 'paths': [
                {'name': 'Calibration ridge' if branch else 'Evidence trail' if len(names) == 1 else 'Bayes path', 'intro': 'How do we learn?', 'biome': 'alpine',
                 'lessons': [{'name': n, 'can': f'explain {n}', 'needs': names[max(0, i - 1):i], 'from': passages[-2:]} for i, n in enumerate(names)]}]}
        elif system.startswith('You write lessons'):
            answer = lesson(data['lesson']['name'])
        elif system.startswith('You test a lesson'):
            right = {'choice': 'A probability', 'number': '1', 'explain': 'A belief.'}
            answer = {'errors': [], 'checks': [{'step': s['step'], 'answer': right[s['kind']], 'doubt': ''} for s in data['steps'] if s['type'] == 'check']}
        else:
            answer = {'pictures': [{'cue': 'A die', 'layers': [['box', 'cream', 50, 55, 60, 60], ['oval', 'ink', 40, 45, 9, 9], ['oval', 'ink', 60, 65, 9, 9]]}]}
        route.fulfill(json={'usage': {'prompt_tokens': 120, 'completion_tokens': 30, 'cost': 0.002}, 'choices': [{'message': {'content': json.dumps(answer)}}]}, headers=CORS)

    def paste(p, text):
        p.get_by_role('button', name='Text paste anything').click()
        p.get_by_label('Text', exact=True).fill(text)
        p.get_by_role('button', name='Add', exact=True).click()
        p.wait_for_selector('#create .file')

    def learn(p):
        """Answers the open lesson from the first step to the end."""
        def forward(selector):
            for _ in range(20):
                if p.locator(selector).count():
                    return
                p.click('#deck .primary')
            raise AssertionError('Never reached ' + selector)
        forward('#lesson .option')
        p.get_by_role('button', name='A probability').click()
        forward('#lesson input[aria-label="Your answer"]')
        p.locator('#lesson input[aria-label="Your answer"]').fill('1')
        p.click('#deck .primary')
        forward('#lesson textarea[aria-label="Your answer"]')
        p.locator('#lesson textarea[aria-label="Your answer"]').fill('Beliefs before evidence')
        p.click('#deck .primary')

    with sync_playwright() as pw:
        p = open_page(pw, lambda p: p.route('https://openrouter.ai/**', service), viewport={'width': 1100, 'height': 900})
        p.get_by_role('button', name='New course').click()
        assert 'needs an AI for this' in p.inner_text('#create .who')
        # The key is typed once and stays in memory.
        p.get_by_role('button', name='Connect an AI').click()
        p.fill('#tutorKey', 'test-secret')
        p.click('#applySettings')
        p.wait_for_selector('#create .who:has-text("OpenRouter")')
        assert not p.evaluate("JSON.stringify(localStorage).includes('test-secret')")
        paste(p, 'Lecture slides\n' + 'Intro to beliefs and evidence. ' * 3500 + 'TAILMARK')
        assert not calls
        p.get_by_role('button', name='Plan my course').click()
        p.wait_for_selector('#outline .stick .primary')
        assert 'TAILMARK' in calls[0][1] and 'Lecture slides' in calls[0][1], 'The end of a long source belongs to the plan'
        assert p.locator('#outline .planLesson').count() == 3
        assert not p.evaluate("Courses.all().some(c=>c.name==='Bayes grove')"), 'Nothing is stored before the learner says so'
        p.get_by_role('button', name='Start learning').click()
        p.wait_for_function("Courses.current()?.name==='Bayes grove' && Courses.lessons(Courses.current()).length===2")
        p.click('#stopCard .primary')
        p.wait_for_selector('#lesson h1:text-is("Prior")')
        assert 'beliefs' in p.inner_text('#lesson') and p.locator('#lesson .katex').count() == 1
        learn(p)
        # No free answer goes to the tutor unnoticed. Rate it or let it be read.
        p.wait_for_selector('#lesson .grades button')
        p.locator('#lesson .grades button').nth(2).click()
        p.wait_for_function("Courses.done(Courses.current(),Courses.lessons(Courses.current())[0].id)")
        # The next lesson of the plan is written now that one is done.
        p.wait_for_function("Courses.lessons(Courses.current()).length===3")
        p.evaluate("App.go('course',{id:Courses.current().id})")
        assert '1 of 3 lessons' in p.inner_text('#where')
        # More material continues the course and keeps what was learned.
        p.get_by_role('button', name='Add', exact=True).click()
        paste(p, 'Related article\nExtra article on evidence')
        p.get_by_role('button', name='Plan the lessons').click()
        p.wait_for_selector('#outline .stick .primary')
        plans = [c for c in calls if c[0].startswith('You plan')]
        assert plans[-1][2]['already_in_course'] == ['Prior', 'Posterior', 'Decision'] and 'Extra article' in plans[-1][1]
        p.get_by_role('button', name='Add to the course').click()
        p.wait_for_function("Writer.missing(Courses.current()).length===1")
        assert p.evaluate("[Courses.current().done.length,Courses.current().pages.length]") == [1, 2]
        # A question on the whiteboard grows a branch of its own.
        p.get_by_role('button', name='Contents').click()
        p.locator('#sidePanel details > summary').nth(1).click()
        p.locator('#sidePanel .lessonRow').filter(has_text='Prior').click()
        p.click('#stopCard .primary')
        lesson_menu(p, 'Draw and talk on the whiteboard')
        p.fill('#draft', 'How does calibration work?')
        p.click('#grow')
        p.wait_for_selector('#create h1:has-text("Deeper into “Prior”")')
        assert p.input_value('#goalText') == 'How does calibration work?'
        p.get_by_role('button', name='Plan the lessons').click()
        p.wait_for_selector('#outline .stick .primary')
        assert 'Prior' in [c for c in calls if c[0].startswith('You plan')][-1][2]['goal']
        p.get_by_role('button', name='Add to the course').click()
        p.wait_for_selector('#course:not([hidden])')
        assert p.evaluate("""()=>{const c=Courses.current(), prior=Courses.lessons(c).find(t=>t.name==='Prior').id
          return c.plan.paths.map(x=>[x.name, x.parent===prior])}""")[-1] == ['Calibration ridge', True]
        # A source can be removed. Its lessons stay, its text leaves the device.
        texts = p.evaluate("Material.list().then(l=>l.map(x=>x.name).sort())")
        assert texts == ['Lecture slides', 'Related article'], texts
        p.get_by_role('button', name='Material', exact=True).click()
        p.get_by_role('button', name='Remove Related article').click()
        p.locator('dialog[open]').get_by_role('button', name='Cancel').click()
        assert p.locator('#sidePanel .sourceRow').count() == 2
        p.get_by_role('button', name='Remove Related article').click()
        p.locator('dialog[open]').get_by_role('button', name='Remove', exact=True).click()
        p.wait_for_function("document.querySelectorAll('#sidePanel .sourceRow').length===1")
        p.wait_for_function("async()=>(await Material.list()).length===1")
        assert p.evaluate("Courses.lessons(Courses.current()).length") >= 3
        # Rename, reload, delete.
        p.reload()
        card = p.locator('.courseCard').filter(has_text='Bayes grove')
        card.get_by_role('button', name='Options for').click()
        p.get_by_role('menuitem', name='Rename').click()
        p.fill('dialog[open] input', 'Probability')
        p.locator('dialog[open]').get_by_role('button', name='Save').click()
        p.reload()
        open_course(p, 'Probability')
        assert '1 of ' in p.inner_text('#where')
        p.click('#back')
        count = p.locator('.courseCard .open').count()
        for choice, left in (('Cancel', count), ('Delete', count - 1)):
            p.get_by_role('button', name='Options for Probability').click()
            p.get_by_role('menuitem', name='Delete').click()
            p.locator('dialog[open]').get_by_role('button', name=choice, exact=True).click()
            p.wait_for_function("n=>document.querySelectorAll('.courseCard .open').length===n", arg=left)
        p.reload()
        p.wait_for_selector('.courseCard .open')
        assert p.locator('.courseCard .open').count() == count - 1 and 'Probability' not in [t.split('\n')[0] for t in p.locator('.courseCard .open').all_inner_texts()]
        assert not p.errors, p.errors
        p.context.browser.close()
    print('Course from pasted text, additions, branch, removal of a source, rename and delete passed', flush=True)


# --- tutors on the desktop ----------------------------------------------------------------

def native():
    def setup(p):
        p.add_init_script("""localStorage['lemmahop-studio-1']??=JSON.stringify({tutor:{provider:'codex'}});window.sent=[];window.__TAURI__={core:{Channel:class{},invoke:async (cmd,args)=>{
          if(cmd==="tutor_tools")return {codex:true,claude:false}
          if(cmd==="tutor"){sent.push(args.request);return {answer:"Pip says hello",usage:{input:10,output:5}}}
          if(cmd!=="studio")return null
          const req=args.request
          if(req.op==="cliInfo")return JSON.stringify({label:"Signed in as tutor@example.org",models:["sample","alternative"],limits:[{used:25,minutes:300}]})
          return JSON.stringify({answer:req.model,usage:{input:80,output:20}})
        }}}""")

    def settings(p):
        p.click('#gear')
        p.click('#tutorSettings')
        p.wait_for_selector("#cliAccount:has-text('tutor@example.org')")

    with sync_playwright() as pw:
        p = open_page(pw, setup, viewport={'width': 1100, 'height': 900})
        settings(p)
        assert '25% used' in p.inner_text('#accountQuota')
        p.select_option('#cliChoice', 'alternative')
        p.click('#applySettings')
        assert p.evaluate("courseTutor.sender()('hello')") == 'alternative'
        p.reload()
        settings(p)
        assert p.input_value('#cliChoice') == 'alternative'
        assert '100 tokens' in p.inner_text('#usageTotals')
        p.click('#applySettings')
        # Pip asks the same account and model, and its replies are counted as well.
        p.click('#today .hero .primary')
        p.click('#askPip')
        p.get_by_label('Your question').fill('Why?')
        p.keyboard.press('Enter')
        p.wait_for_selector('#talk:has-text("Pip says hello")')
        assert p.evaluate("[sent[0].provider,sent[0].model]") == ['codex', 'alternative']
        p.keyboard.press('Escape')
        settings(p)
        assert '115 tokens' in p.inner_text('#usageTotals')
        p.select_option('#cliChoice', '')
        p.click('#applySettings')
        assert p.evaluate("courseTutor.sender()('hello')") == ''
        assert not p.errors, p.errors
        p.context.browser.close()
    print('Desktop account, model choice and usage passed', flush=True)


start = time.time()
with ThreadPoolExecutor(3) as pool:
    for part in [pool.submit(whiteboard), pool.submit(courses), pool.submit(native)]:
        part.result()
print(f'Studio passed in {time.time() - start:.1f} s')
