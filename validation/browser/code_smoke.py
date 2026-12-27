"""Code inside a lesson looks like code: worked examples, gaps, lines to order, and what Pip knows about it."""
import english
import json
import shutil
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
TUTOR = """(()=>{
  if(window.origin==='null')return;
  window.calls=[];window.reply=()=>'Look at line 3.';
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='tutor'){calls.push(data.request);const value=reply(data.request);
      return typeof value==='string'?{answer:value,data:null,usage:{input:1,output:1}}:{answer:JSON.stringify(value),data:value,usage:{input:1,output:1}}}
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    return null}}};
})()"""
# Lessons that were written before had the code in the text of a line.
OLD = {"type": "example", "title": "Count negative integers in [4, -2, -2, 0]", "steps": [
    {"text": "fn count_negative(nums: &[i32]) -> i32 {", "ask": "Why accept a shared slice rather than take ownership of the vector?"},
    {"text": "let mut count = 0; // No matches yet."},
    {"text": "for &n in nums { // Read 4, -2, -2, then 0 as integers.", "ask": "What type would n have without the & in the pattern?"},
    {"text": "if n < 0 { count += 1; } // Both occurrences of -2 count."},
    {"text": "} // The counter went from 0 to 1 to 2."}]}
NEW = {"type": "example", "title": "The largest of `[4, 9]`", "lang": "rust", "steps": [
    {"code": "fn largest(values: &[i32]) -> i32 {", "text": "Borrows the list."},
    {"code": "    let mut best = values[0];", "text": "Starts with `4`."},
    {"code": "    for &value in values {\n        best = best.max(value);\n    }", "ask": "Why `&value`?"},
    {"code": "    best"}, {"code": "}"}]}
MATHS = {"type": "example", "steps": [{"text": "One tenth of 40 is $40 / 10 = 4$."}, {"text": "x = 3"}]}
LAST = {"type": "check", "kind": "explain", "prompt": "Why?", "answer": "So.", "points": ["so"]}
TASK = {"type": "check", "kind": "code", "prompt": "Write `count_at_least(nums, limit) -> int`. Then `count_at_least([4, 7], 7)` returns 1, and 0 for an empty list.",
        "starter": "def count_at_least(nums, limit):\n    ...", "solution": "def count_at_least(nums, limit):\n    return sum(n >= limit for n in nums)",
        "tests": [{"call": "count_at_least([4, 7], 7)", "want": "1"}, {"call": "count_at_least([], 7)", "want": "0"}], "why": "It counts."}
gap = lambda **more: {"type": "check", "kind": "gap", "why": "That is why.", "hint": "Look closely.", **more}


def app(work):
    """Every part has a browser of its own, so they run at the same time."""
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))

        def page(**options):
            p = browser.new_context(**{"reduced_motion": "reduce", "viewport": {"width": 1000, "height": 900}, **options}).new_page()
            p.set_default_timeout(8000)
            p.errors = []
            p.on("pageerror", lambda e: p.errors.append(str(e)))
            p.add_init_script(TUTOR)
            p.goto(f"http://127.0.0.1:{server.server_port}/")
            p.wait_for_function("!!window.codeEditor")
            return p

        work(page)
        browser.close()


def lesson(p, *steps):
    p.evaluate("""(steps) => { const c = structuredClone(Courses.bundled('chance')), t = c.areas[0].lessons[0];
      App.go('today'); if (Courses.get('x')) Courses.remove('x');
      Courses.add({ id: 'x', name: 'X', pages: [], done: [], areas: [{ ...c.areas[0], lessons: [{ ...t, id: 'x1', name: 'Counting', steps, cards: [] }] }] });
      App.go('lesson', { course: 'x', lesson: 'x1', fresh: true }) }""", list(steps))
    p.wait_for_selector("#lesson .step")


ROWS = """() => [...document.querySelectorAll('#lesson .figure.example li')].map((li) => ({
  code: [...li.querySelectorAll(':scope > code')].map((c) => c.textContent), does: li.querySelector('.does')?.textContent, why: li.querySelector('.why')?.textContent,
  n: [...li.querySelectorAll('.n')].map((x) => x.textContent).join() }))"""


def examples(page):
    for width in (1000, 390):
        p = page(viewport={"width": width, "height": 844})
        lesson(p, OLD, LAST)
        assert p.locator("#lesson .program li").count() == 1
        for _ in range(4):
            assert "Next line" in p.inner_text("#deck .primary")
            p.click("#deck .primary")
        rows = p.evaluate(ROWS)
        assert [r["code"] for r in rows] == [["fn count_negative(nums: &[i32]) -> i32 {"], ["    let mut count = 0;"], ["    for &n in nums {"], ["        if n < 0 { count += 1; }"], ["    }"]], rows
        assert rows[1]["does"] == "No matches yet." and rows[4]["does"] == "The counter went from 0 to 1 to 2." and rows[2]["why"].startswith("What type"), rows
        assert p.inner_text("#lesson .program .tok-keyword >> nth=0") == "fn"
        look = p.evaluate("""() => { const box = document.querySelector('#lesson .program'), li = box.querySelectorAll('li')[1], r = (q) => li.querySelector(q).getBoundingClientRect();
          return { mono: getComputedStyle(li.querySelector('code')).fontFamily.includes('mono'), beside: r('.does').left > r('code .tok-number').right && Math.abs(r('.does').top - r('code').top) < 8, wide: box.scrollWidth - box.clientWidth, page: document.documentElement.scrollWidth - innerWidth } }""")
        assert look["mono"] and look["beside"] is (width == 1000) and look["wide"] <= 0 and look["page"] <= 0, (width, look)

        # A closing bracket comes along with the line before it.
        lesson(p, NEW, LAST)
        for _ in range(3):
            p.click("#deck .primary")
        rows = p.evaluate(ROWS)
        assert "Continue" in p.inner_text("#deck .primary") and [r["n"] for r in rows] == ["1", "2", "3,4,5", "6", "7"], rows
        assert rows[2]["code"][1] == "        best = best.max(value);" and rows[2]["why"] == "Why &value?" and p.locator("#lesson .figTitle code").inner_text() == "[4, 9]"

        # Everything that is no program looks as before.
        lesson(p, MATHS, LAST)
        assert p.locator("#lesson .program").count() == 0 and p.locator("#lesson .example .katex").count() == 1
        assert not p.errors, p.errors
    read = lambda s: p.evaluate("(s) => !!programOf(s)", s)
    lines = lambda *t: {"steps": [{"text": x} for x in t]}
    assert read(lines("total = 0", "for x in [1, 2]:", "    total += x  # 1, then 3")) and read(lines("const a = [1, 2];", "a.map((x) => x * 2);"))
    for prose in (("Add both numbers.", "Divide by two."), ("Multiply", "Add"), ("6 / 2 = 3", "3 + 1 = 4"), ("x = 3", "y = 2 * x"), ("Result: 2", "Total: 5"), ("Erst addieren;", "dann teilen."), ("for", "if")):
        assert not read(lines(*prose)), prose
    # The writer is told when the lines are not a whole program.
    whole = lambda *code, lang=None: p.evaluate("([s, l]) => wholeProgram(s, l)", [[{"code": c} for c in code], lang])
    assert whole("def f(x):", "    return x") and whole("fn f() {", "}", lang="rust") and whole("func f() {", lang="go")
    assert not whole("fn f() {", "    1", lang="rust") and not whole("def f(x):", "return x") and not whole("for x in y:")
    assert not p.errors, p.errors


def gaps(page):
    p = page()
    lesson(p, gap(prompt="A caller owns a vector named temperatures. Fill the gap with the single symbol that borrows the vector: count_negative(___temperatures);", accept=["&"]), LAST)
    assert p.inner_text("#lesson .prompt").endswith("borrows the vector:")
    line = lambda: p.evaluate("document.querySelector('#lesson .codeGap').textContent")
    assert line() == "count_negative(temperatures);"
    size = lambda: p.evaluate("""() => { const r = (x) => x.getBoundingClientRect(), i = document.querySelector('.codeGap input'); return [r(i).width, r(document.querySelector('.codeGap')).height] }""")
    narrow, height = size()
    assert narrow < 70 and height < 80, (narrow, height)
    # Another sign is wrong. It used to count as right.
    p.click(".codeGap input")
    p.keyboard.type("*")
    p.keyboard.press("Enter")
    assert "Look closely." in p.inner_text("#lesson .feedback.wrong")
    p.fill("#lesson .codeGap input", "&&&&&&&&")
    p.wait_for_function("(n) => document.querySelector('.codeGap input').getBoundingClientRect().width > n + 20", arg=narrow)
    p.fill("#lesson .codeGap input", "&")
    p.keyboard.press("Enter")
    p.wait_for_selector("#lesson .feedback.right")

    lesson(p, gap(prompt="Which word makes `count` changeable?", code="let ___ count = 0;\ncount += 1;", lang="rust", accept=["mut"]), LAST)
    assert line() == "let  count = 0;\ncount += 1;" and p.locator("#lesson .prompt code").inner_text() == "count" and p.locator(".codeGap .tok-keyword").first.inner_text() == "let"
    p.click("#deck >> text=I don’t know")
    assert p.input_value(".codeGap input") == "mut" and p.locator("#lesson .feedback strong code").inner_text() == "mut", p.inner_text("#lesson .feedback")

    # A word in a sentence, and a piece of code in the middle of one.
    lesson(p, gap(prompt="A value that is lent is called ___ in Rust.", accept=["borrowed"]), LAST)
    assert p.locator(".codeGap").count() == 0 and p.locator("#lesson .gapLine input").bounding_box()["width"] > 150
    lesson(p, gap(prompt="With `let ___ n = 0;` the value of n can change.", accept=["mut"]), LAST)
    assert [x.strip() for x in p.locator("#lesson .gapLine code").all_inner_texts()] == ["let", "n = 0;"]
    assert "`" not in p.inner_text("#lesson .gapLine")
    split = lambda prompt, accept: p.evaluate("([prompt, accept]) => codeGap({ prompt, accept: [accept] })", [prompt, accept])
    for prompt, accept in (("Solve it: x = ___", "3"), ("Calculate: f(2) = ___", "4"), ("Think: a proven step is called a ___.", "lemma"), ("Say it: P(A) + P(B) = ___", "1")):
        assert split(prompt, accept) is None, prompt
    assert split("What does it print? print(len(___))", "values") == {"prompt": "What does it print?", "code": "print(len(___))"}

    # Lines of code to put in order, and code in the options.
    lesson(p, {"type": "check", "kind": "order", "prompt": "Put them in order.", "items": ["`fn twice(x: i32) -> i32 {`", "`    x * 2`", "`}`"], "why": "So."}, LAST)
    texts = p.evaluate("[...document.querySelectorAll('.orderList code.text')].map((x) => x.textContent)")
    assert sorted(texts) == sorted(["fn twice(x: i32) -> i32 {", "    x * 2", "}"]), texts
    lesson(p, {"type": "check", "kind": "choice", "prompt": "What is right?", "options": [{"text": "`&mut` lends it"}, {"text": "It costs $2$ `i32`", "why": "No."}], "correct": 0, "why": "So."}, LAST)
    assert sorted(p.locator(".option code").all_inner_texts()) == ["&mut", "i32"] and p.locator(".option .katex").count() == 1 and "`" not in p.inner_text(".options")
    assert not p.errors, p.errors


def sentences(page):
    """What the writer marks as code looks like code, and nothing else does."""
    p = page()
    ask = {"type": "check", "kind": "explain", "prompt": "Why can a Rust function use `nums: &[i32]` and `for &n in nums` to read integers? What does each `&` do?",
           "answer": "`&[i32]` only borrows.", "points": ["`&n` unpacks the reference"]}
    lesson(p, NEW, ask)
    while not p.locator("#lesson .prompt").count():
        p.click("#deck .primary")
    assert p.locator("#lesson .prompt .snippet").all_inner_texts() == ["nums: &[i32]", "for &n in nums", "&"]
    assert p.locator("#lesson .prompt .tok-keyword").all_inner_texts() == ["for", "in"]
    p.fill("#lesson .steps textarea", "It borrows")
    # Pip answers in the same colours.
    p.evaluate("window.reply = () => 'Read `for &n in nums` again.'")
    p.click("#askPip")
    p.fill("#askForm textarea", "Is that right?")
    p.press("#askForm textarea", "Enter")
    p.wait_for_selector("#talk .snippet .tok-keyword")
    assert p.locator("#talk .snippet").inner_text() == "for &n in nums"
    # And so do the recalls of later days, which mix the lessons.
    p.evaluate("Courses.update('x', (c) => ({ ...c, done: ['x1'] })); App.go('lesson', { recall: [{ course: 'x', lesson: 'x1' }] })")
    p.wait_for_selector("#lesson .prompt .tok-keyword")
    assert p.locator("#lesson .prompt .snippet").count() == 3
    # The app does not look for code by itself.
    lesson(p, {"type": "text", "text": "Read nums: &[i32] and count_at_least([4, 7], 7) here."}, NEW, LAST)
    p.wait_for_selector("#lesson .step")
    assert p.locator("#lesson .snippet").count() == 0
    assert not p.errors, p.errors


def pip(page):
    p = page()
    lesson(p, {"type": "check", "kind": "choice", "prompt": "Which one counts?", "options": [{"text": "sum"}, {"text": "max", "why": "No."}, {"text": "min", "why": "No."}], "correct": 0, "why": "So."}, TASK, LAST)
    p.click("#lesson .option:has-text('max')")
    p.click("#lesson .option:has-text('sum')")
    p.click("#deck .primary")
    p.wait_for_selector(".codeTask .cm-content")
    assert p.locator("#lesson .prompt code").all_inner_texts()[-2:] == ["count_at_least(nums, limit) -> int", "count_at_least([4, 7], 7)"], p.locator("#lesson .prompt code").all_inner_texts()

    def ask(question):
        n = p.evaluate("calls.length")
        p.fill("#askForm textarea", question)
        p.press("#askForm textarea", "Enter")
        p.wait_for_function("(n) => calls.length > n && !document.querySelector('#talk .thinking')", arg=n)
        return json.loads(p.evaluate("calls.at(-1).prompt").split("\n")[1])

    own = "def count_at_least(nums, limit):\n    found = 0\n    for n in nums:\n        if (n >= limit):\n            found += 1\n    return found"
    p.click(".codeTask .cm-content")
    p.keyboard.press("ControlOrMeta+a")
    p.keyboard.insert_text(own)
    p.click("#askPip")
    sent = ask("Is this right?")
    assert sent["their_work"]["code"] == own and sent["open_question"]["prompt"] == TASK["prompt"], sent
    p.click("#deck .primary")
    # The first run starts Python, and a busy machine needs time for that.
    p.wait_for_function("document.querySelectorAll('#lesson .feedback.right').length === 2", timeout=60000)
    # Solved, and Pip still knows what they wrote.
    sent = ask("Do I write good code?")
    first, task = [x for x in sent["seen_so_far"] if "question" in x]
    assert "open_question" not in sent and task["their_answer"] == own and task["how_it_went"] == "right at the first try", sent
    assert first["their_answer"] == "sum" and first["how_it_went"] == "right after 2 tries", first
    assert "Never say that you cannot see it" in p.evaluate("calls.at(-1).system")
    # Also when the lesson went on.
    p.click("#deck .primary")
    sent = ask("And now?")
    # The question they missed is back, so what they said to it is left out.
    assert [x["their_answer"] for x in sent["seen_so_far"] if "question" in x] == [own] and sent["open_question"]["kind"] == "choice", sent
    assert not p.errors, p.errors


with ThreadPoolExecutor(4) as pool:
    for job in [pool.submit(app, part) for part in (examples, gaps, sentences, pip)]:
        job.result()
print("Code in lessons passed")
