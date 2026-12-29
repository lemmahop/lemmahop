"""Every kind of step fits on a narrow phone, also with the long words of German."""
import os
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
WORD = "Rechtsschutzversicherungsgesellschaften"
FORMULA = r"$$P(\text{krank}\mid\text{positiv})=\frac{P(\text{positiv}\mid\text{krank})\,P(\text{krank})}{P(\text{positiv}\mid\text{krank})\,P(\text{krank})+P(\text{positiv}\mid\text{gesund})\,P(\text{gesund})}$$"
SHORT = r"$P(\text{krank}\mid\text{positiv})=\frac{P(\text{positiv}\mid\text{krank})P(\text{krank})}{P(\text{positiv}\mid\text{krank})P(\text{krank})+P(\text{positiv}\mid\text{gesund})P(\text{gesund})}$"
CODE = "def durchschnittliche_bearbeitungsdauer_je_abteilung(anfragen, abteilungen):\n    return {a: sum(x.dauer for x in anfragen if x.abteilung == a) for a in abteilungen}"
BRIEF = r"$P(\text{krank}\mid\text{positiv})=\frac{99}{99+495}\approx 0{,}17$"
SOURCES = ["Nutzerinterviews", "Nutzungsdaten", "Supportanfragen"]


def check(kind, **more):
    return {"type": "check", "kind": kind, "prompt": "Bei einer Rezept-App brechen viele Nutzer den Einkauf ab. Was passt?", "why": f"Darum: {WORD}. {FORMULA}", "hint": f"Denk an {WORD}.", **more}


def sort(bins):
    items = ["In welchem Schritt steigen die meisten Nutzer aus?", "Welche Schwierigkeiten melden Nutzer dem Support immer wieder?", WORD]
    return check("sort", bins=bins, items=[{"text": t, "bin": i % len(bins), "why": f"Das ist {bins[i % len(bins)]}."} for i, t in enumerate(items)])


STEPS = {
    "text": {"type": "text", "title": WORD, "text": f"{WORD} und `{'x' * 60}` und {SHORT}\n\n- {SHORT}\n- Kurz: {BRIEF}\n\n{FORMULA}"},
    "flow": {"type": "figure", "kind": "flow", "title": WORD, "items": [WORD, "Prüfen", *SOURCES]},
    "bars": {"type": "figure", "kind": "bars", "unit": "Anfragen", "bars": [{"label": x, "value": v} for x, v in ((WORD, 12345), ("Nutzungsdaten", 6789))]},
    "table": {"type": "figure", "kind": "table", "head": ["Frage", *SOURCES], "rows": [[WORD, "ja", "nein", BRIEF], ["Kurz", WORD, "nein", "ja"]]},
    "cases": {"type": "figure", "kind": "cases", "a": WORD, "b": "Supportanfragen", "both": 12, "onlyA": 34, "onlyB": 56, "neither": 289},
    "code": {"type": "figure", "kind": "code", "code": CODE, "lang": "python"},
    "try bars": {"type": "try", "kind": "bars", "task": WORD, "sliders": [{"id": "n", "label": WORD, "min": 0, "max": 10, "step": 1, "value": 5, "unit": "Anfragen"}], "bars": [{"label": WORD, "value": "n*1000"}, {"label": "Rest", "value": "10-n"}]},
    "try cases": {"type": "try", "kind": "cases", "a": WORD, "b": "Supportanfragen", "both": 12, "onlyA": 34, "onlyB": 5, "neither": 78},
    "plot": {"type": "try", "kind": "plot", "x": [0, 10], "y": [0, 10], "xLabel": WORD, "yLabel": "Supportanfragen", "sliders": [{"id": "a", "label": WORD, "min": 0, "max": 2, "step": 0.1, "value": 1}], "curves": [{"y": "a*x", "label": WORD}], "readouts": [{"label": WORD, "value": "a*1000"}]},
    "example": {"type": "example", "title": WORD, "lang": "python", "steps": [{"text": f"{WORD}: {SHORT}"}, {"code": CODE, "text": "Rechnet die Dauer aus."}]},
    "choice": check("choice", correct=0, options=[{"text": WORD}, {"text": SHORT, "why": WORD}, {"text": f"`{CODE.splitlines()[0]}`", "why": "Nein."}]),
    "choice about code": check("choice", code=CODE, lang="python", correct=0, options=[{"text": "Ja"}, {"text": "Nein", "why": "Doch."}]),
    "number": check("number", answer=12, tolerance=0, unit="Bearbeitungsstunden je Abteilung"),
    "order": check("order", items=[WORD, BRIEF, "Die Supportanfragen lesen"]),
    "order of code": check("order", items=[f"`{line.strip()}`" for line in CODE.splitlines()] + ["`print(1)`"]),
    "sort in three": sort(SOURCES),
    "sort in long words": sort([WORD, "Ergebnisse aus der Befragung der Kundschaft im letzten Jahr"]),
    "sort in two": sort(["Ja", "Nein"]),
    "gap": {**check("gap", accept=["Supportanfragen"]), "prompt": f"{WORD} lesen zuerst ___ und dann {SHORT}."},
    "code task": check("code", lang="python", starter=CODE, solution=CODE, tests=[{"call": "durchschnittliche_bearbeitungsdauer_je_abteilung([], ['Support', 'Vertrieb'])", "want": "{'Support': 0, 'Vertrieb': 0}"}, {"call": "durchschnittliche_bearbeitungsdauer_je_abteilung([], [])", "want": "{}"}]),
    "explain": check("explain", answer=f"{WORD}. {SHORT}", points=[WORD, "Nutzungsdaten"]),
}
COURSE = """(steps) => {
  const base = structuredClone(Courses.bundled('chance')).areas[0].lessons[0];
  Courses.add({ id: 'x', name: 'X', pages: [], done: [], target: {}, evidence: {}, areas: [{ source: 'p', name: 'P', biome: 'alpine',
    lessons: steps.map((step, i) => ({ ...base, id: 't' + i, name: 'Idee', can: 'es', concept: 'Idee ' + i, requires: [], cards: [], steps: [step, { type: 'text', text: 'Ende.' }] })) }] });
  return steps.map((step) => Lesson.problem?.(step)).map((x, i) => x && i + ': ' + x).filter(Boolean);
}"""
# What reaches over the edge of the page, or of the box it belongs to, and cannot be scrolled there.
WIDE = """() => {
  const seen = [];
  if (document.documentElement.scrollWidth > innerWidth) seen.push('the page is ' + document.documentElement.scrollWidth);
  for (const x of document.querySelectorAll('#lesson *, #deck *')) {
    if (!x.checkVisibility({ visibilityProperty: true }) || x.closest('.katex-mathml, svg svg, .cm-editor, [aria-hidden] svg')) continue;
    let box = x.parentElement;
    while (box && getComputedStyle(box).overflowX === 'visible') box = box.parentElement;
    const scrolls = box && ['auto', 'scroll'].includes(getComputedStyle(box).overflowX) && box !== document.documentElement && box !== document.body;
    const r = x.getBoundingClientRect(), edge = x.closest('.check, .figure, .options, .sortItem')?.getBoundingClientRect().right ?? innerWidth;
    if (r.width > 1 && !scrolls && r.right > Math.min(edge, innerWidth) + 1) seen.push(x.outerHTML.slice(0, 90) + ' ends at ' + Math.round(r.right) + ' of ' + Math.round(Math.min(edge, innerWidth)));
    if (x.matches('button, .text, .sortItem > *') && x.scrollWidth > x.clientWidth + 2 && getComputedStyle(x).display !== 'inline') seen.push(x.outerHTML.slice(0, 90) + ' cuts its text');
  }
  return seen.slice(0, 4);
}"""


def at(width):
    bad = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        p = browser.new_context(locale="de-DE", reduced_motion="reduce", viewport={"width": width, "height": 800}, has_touch=width < 700, is_mobile=width < 700).new_page()
        p.set_default_timeout(15000)
        p.on("pageerror", lambda e: bad.append(str(e)))
        p.goto(f"http://127.0.0.1:{server.server_port}/")
        p.wait_for_function("!!window.codeEditor")
        wrong = p.evaluate(COURSE, list(STEPS.values()))
        assert not wrong, wrong
        for i, name in enumerate(STEPS):
            p.evaluate(f"App.go('lesson', {{ course: 'x', lesson: 't{i}', fresh: true }})")
            p.wait_for_selector("#lesson .step")
            p.wait_for_timeout(120)
            if os.environ.get("SHOTS"):
                p.screenshot(path=f"{os.environ['SHOTS']}/{name.replace(' ', '-')}-{width}.png")
            bad += [f"{name} at {width}: {x}" for x in p.evaluate(WIDE)]
            # The explanation after an answer has long words and formulas as well.
            if name.startswith(("sort", "choice", "order")):
                if name.startswith("choice"):
                    p.evaluate("document.querySelector('.option[data-index=\"1\"]').click()")
                else:
                    p.evaluate("for (const x of document.querySelectorAll('.sortItem')) x.querySelector('button:last-child').click()")
                    p.evaluate("document.querySelector('#deck .primary').click()")
                p.wait_for_selector("#lesson .feedback")
                p.wait_for_timeout(120)
                if os.environ.get("SHOTS"):
                    p.screenshot(path=f"{os.environ['SHOTS']}/{name.replace(' ', '-')}-{width}-after.png", full_page=True)
                bad += [f"{name} at {width}, answered: {x}" for x in p.evaluate(WIDE)]
        browser.close()
    return bad


with ThreadPoolExecutor() as pool:
    bad = [x for part in pool.map(at, (320, 390, 1000)) for x in part]
assert not bad, "\n" + "\n".join(bad)
print("Every kind of step fits on a phone")
