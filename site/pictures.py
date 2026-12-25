"""Takes the pictures of the landing page from the real app: pnpm run build:ui && python3 site/pictures.py

The course about vaccines is an example. It has names but no lessons behind them."""
import base64
import shutil
import subprocess
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

HERE = Path(__file__).parent
OUT = HERE / "pictures"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve(folder):
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=folder))
    Thread(target=server.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{server.server_port}/"


# Per path: its landscape, its name, and its lessons with the ones they build on.
COURSE = {
    "en": {
        "name": "How vaccines work",
        "goal": "Understand how a vaccine protects me and what its numbers mean",
        "paths": [
            ("woodland", "Your body’s guards", [("Friend or foe", []), ("The first line", [0]), ("Keys and locks", [0]), ("Cells that remember", [1, 2])]),
            ("alpine", "What a vaccine does", [("A harmless preview", [3]), ("Kinds of vaccines", [4]), ("Why a second dose", [4]), ("Side effects", [5, 6])]),
            ("autumn", "Reading the numbers", [("What 95 % means", [4]), ("Protecting others", [8]), ("Read a vaccine study", [8, 9])]),
        ],
        "can": "tell the kinds of vaccines apart",
        "code": "Protection in numbers",
        "text": "A vaccine is tested with two groups. One gets the vaccine, the other a dummy shot. Then both live on as usual.",
        "prompt": "Write `protection(ill, dummy)`. It says how many percent fewer people fell ill with the vaccine. With 5 ill against 100 it gives 95.",
        "why": "The part that did not fall ill, compared with the group without the vaccine.",
        "hint": "First work out the share that still fell ill.",
        "zero": "If nobody fell ill in either group, there is nothing to compare. Return 0.",
    },
    "de": {
        "name": "Wie Impfungen wirken",
        "goal": "Verstehen, wie eine Impfung mich schützt und was ihre Zahlen bedeuten",
        "paths": [
            ("woodland", "Die Wächter deines Körpers", [("Freund oder Feind", []), ("Die erste Abwehr", [0]), ("Schlüssel und Schloss", [0]), ("Zellen mit Gedächtnis", [1, 2])]),
            ("alpine", "Was eine Impfung tut", [("Harmlos geübt", [3]), ("Arten von Impfungen", [4]), ("Warum zweimal", [4]), ("Nebenwirkungen", [5, 6])]),
            ("autumn", "Zahlen verstehen", [("Was 95 % heißt", [4]), ("Andere schützen", [8]), ("Eine Impfstudie lesen", [8, 9])]),
        ],
        "can": "die Arten von Impfungen unterscheiden",
        "code": "Schutz in Zahlen",
        "text": "Eine Impfung wird mit zwei Gruppen geprüft. Die eine bekommt die Impfung, die andere eine Spritze ohne Wirkstoff. Dann leben beide weiter wie immer.",
        "prompt": "Schreib `protection(ill, dummy)`. Es sagt, wie viel Prozent weniger Menschen mit der Impfung krank wurden. Bei 5 Kranken gegen 100 kommt 95 heraus.",
        "why": "Der Teil, der nicht krank wurde, verglichen mit der Gruppe ohne Impfung.",
        "hint": "Rechne erst den Anteil aus, der trotzdem krank wurde.",
        "zero": "Wenn in beiden Gruppen niemand krank wurde, gibt es nichts zu vergleichen. Gib 0 zurück.",
    },
    "es": {
        "name": "Cómo funcionan las vacunas",
        "goal": "Entender cómo me protege una vacuna y qué significan sus números",
        "paths": [
            ("woodland", "Los guardianes de tu cuerpo", [("Amigo o enemigo", []), ("La primera defensa", [0]), ("Llaves y cerraduras", [0]), ("Células que recuerdan", [1, 2])]),
            ("alpine", "Qué hace una vacuna", [("Un ensayo sin peligro", [3]), ("Tipos de vacunas", [4]), ("Por qué una segunda dosis", [4]), ("Efectos secundarios", [5, 6])]),
            ("autumn", "Entender los números", [("Qué significa el 95 %", [4]), ("Proteger a los demás", [8]), ("Leer un estudio de vacunas", [8, 9])]),
        ],
        "can": "distinguir los tipos de vacunas",
        "code": "La protección en números",
        "text": "Una vacuna se prueba con dos grupos. Uno recibe la vacuna, el otro una inyección sin efecto. Después los dos siguen con su vida normal.",
        "prompt": "Escribe `protection(ill, dummy)`. Dice en qué porcentaje enfermaron menos personas con la vacuna. Con 5 enfermos frente a 100 da 95.",
        "why": "La parte que no enfermó, en comparación con el grupo sin la vacuna.",
        "hint": "Calcula primero la proporción que enfermó de todos modos.",
        "zero": "Si nadie enfermó en ninguno de los dos grupos, no hay nada que comparar. Devuelve 0.",
    },
    "fr": {
        "name": "Comment marchent les vaccins",
        "goal": "Comprendre comment un vaccin me protège et ce que veulent dire ses chiffres",
        "paths": [
            ("woodland", "Les gardiens de ton corps", [("Ami ou ennemi", []), ("La première défense", [0]), ("Clés et serrures", [0]), ("Des cellules qui se souviennent", [1, 2])]),
            ("alpine", "Ce que fait un vaccin", [("Un aperçu sans danger", [3]), ("Les types de vaccins", [4]), ("Pourquoi une deuxième dose", [4]), ("Les effets secondaires", [5, 6])]),
            ("autumn", "Lire les chiffres", [("Ce que veut dire 95 %", [4]), ("Protéger les autres", [8]), ("Lire une étude sur un vaccin", [8, 9])]),
        ],
        "can": "distinguer les types de vaccins",
        "code": "La protection en chiffres",
        "text": "On teste un vaccin avec deux groupes. L’un reçoit le vaccin, l’autre une piqûre sans principe actif. Ensuite, les deux continuent à vivre comme d’habitude.",
        "prompt": "Écris `protection(ill, dummy)`. La fonction dit combien de personnes en moins sont tombées malades avec le vaccin, en pour cent. Avec 5 malades contre 100, elle donne 95.",
        "why": "La part qui n’est pas tombée malade, par rapport au groupe sans vaccin.",
        "hint": "Calcule d’abord la part qui est quand même tombée malade.",
        "zero": "Si personne n’est tombé malade dans aucun des deux groupes, il n’y a rien à comparer. Renvoie 0.",
    },
    "tr": {
        "name": "Aşılar nasıl çalışır",
        "goal": "Bir aşının beni nasıl koruduğunu ve sayılarının ne anlama geldiğini anlamak",
        "paths": [
            ("woodland", "Vücudunun bekçileri", [("Dost mu, düşman mı", []), ("İlk savunma hattı", [0]), ("Anahtarlar ve kilitler", [0]), ("Hatırlayan hücreler", [1, 2])]),
            ("alpine", "Bir aşı ne yapar", [("Zararsız bir ön gösterim", [3]), ("Aşı türleri", [4]), ("Neden ikinci doz", [4]), ("Yan etkiler", [5, 6])]),
            ("autumn", "Sayıları okumak", [("%95 ne demek", [4]), ("Başkalarını korumak", [8]), ("Bir aşı araştırmasını oku", [8, 9])]),
        ],
        "can": "aşı türlerini birbirinden ayırmak",
        "code": "Sayılarla koruma",
        "text": "Bir aşı iki grupla sınanır. Biri aşıyı, öbürü etkisiz bir iğneyi olur. Sonra iki grup da her zamanki gibi yaşamaya devam eder.",
        "prompt": "`protection(ill, dummy)` fonksiyonunu yaz. Fonksiyon, aşıyla yüzde kaç daha az kişinin hastalandığını söyler. 100 hastaya karşı 5 hasta varsa 95 verir.",
        "why": "Aşısız gruba kıyasla hastalanmayan kısım.",
        "hint": "Önce yine de hastalananların payını hesapla.",
        "zero": "İki grupta da kimse hastalanmadıysa karşılaştıracak bir şey yoktur. 0 döndür.",
    },
}
# A small picture for every written lesson, in the shapes that lessons use as well.
SCENES = [
    [["oval", "sky", 34, 54, 40, 40], ["oval", "rose", 72, 48, 30, 30], ["line", "ink", 72, 26, 72, 18], ["line", "ink", 92, 48, 99, 48], ["line", "ink", 72, 68, 72, 76], ["oval", "ink", 34, 54, 12, 12]],
    [["box", "stone", 24, 66, 22, 44], ["box", "stone", 50, 60, 22, 56], ["box", "stone", 76, 66, 22, 44], ["star", "sun", 50, 20, 22]],
    [["oval", "sun", 28, 50, 34, 34], ["oval", "cream", 28, 50, 14, 14], ["line", "sun", 44, 50, 88, 50], ["line", "sun", 72, 50, 72, 64], ["line", "sun", 86, 50, 86, 64]],
    [["oval", "leaf", 50, 56, 62, 54], ["oval", "cream", 50, 54, 28, 26], ["star", "sun", 50, 54, 20]],
    [["box", "sky", 46, 54, 46, 20], ["line", "ink", 69, 54, 95, 54], ["line", "ink", 23, 54, 10, 54], ["line", "ink", 10, 42, 10, 66], ["box", "cream", 40, 54, 26, 10]],
    [["box", "rose", 24, 64, 20, 42], ["box", "sun", 50, 58, 20, 54], ["box", "leaf", 76, 64, 20, 42], ["box", "cream", 24, 40, 12, 8], ["box", "cream", 50, 28, 12, 8], ["box", "cream", 76, 40, 12, 8]],
    [["line", "leaf", 14, 84, 40, 58], ["line", "leaf", 40, 58, 54, 70], ["line", "leaf", 54, 70, 88, 22], ["oval", "sun", 40, 58, 14, 14], ["oval", "sun", 88, 22, 18, 18]],
    [["box", "cream", 50, 56, 20, 60], ["oval", "rose", 50, 82, 28, 28], ["line", "rose", 50, 78, 50, 46]],
]
ADD = """([d, scenes]) => {
  const base = Courses.bundled('learning').areas[0].lessons[0], names = d.paths.flatMap((p) => p[2].map((x) => x[0]));
  let n = 0;
  const paths = d.paths.map(([biome, name, lessons], p) => ({ id: 'v' + p, name, biome, intro: '', lessons: lessons.map(([name, needs]) => ({ id: 'v-' + n++, name, can: d.can, needs: needs.map((i) => names[i]) })) })),
    // The first two paths are written. The third is still a plan.
    areas = paths.slice(0, 2).map((p) => ({ source: p.id, name: p.name, biome: p.biome, version: 1, lessons: p.lessons.map((t, i) => ({ ...structuredClone(base), ...t, scene: { cue: t.name, layers: scenes[p.id[1] * 4 + i] }, concept: t.name, requires: t.needs.map((x) => 'v-' + names.indexOf(x)), cards: [] })) })),
    done = [0, 1, 2, 3, 4], DAY = 864e5;
  let c = { id: 'v', name: d.name, pages: [], done: done.map((i) => 'v-' + i), areas, evidence: {}, target: { goal: d.goal }, plan: { device: 'd', write: 'paused', about: d.name, paths } };
  for (const i of done) for (const ago of [24 - 2 * i, 12 - i]) c = Memory.rate(c, 'v-' + i, 3, Date.now() - ago * DAY);
  const task = { type: 'check', kind: 'code', prompt: d.prompt, starter: 'def protection(ill, dummy):\\n    ...', solution: 'def protection(ill, dummy):\\n    if dummy == 0:\\n        return 0\\n    return round(100 * (1 - ill / dummy))',
    tests: [{ call: 'protection(5, 100)', want: '95' }, { call: 'protection(0, 80)', want: '100' }, { call: 'protection(30, 120)', want: '75' }, { call: 'protection(0, 0)', want: '0', why: d.zero }, { call: 'protection(60, 60)', want: '0' }], why: d.why, hint: d.hint };
  Courses.add(c);
  Courses.add({ id: 'w', name: d.name, pages: [], done: [], areas: [{ ...areas[0], source: 'w', lessons: [{ ...structuredClone(base), id: 'w1', name: d.code, concept: d.code, requires: [], cards: [], steps: [{ type: 'text', text: d.text }, task] }] }] });
}"""
CODE = "def protection(ill, dummy):\n    still_ill = ill / dummy\n    return round(100 * (1 - still_ill))"


SHRINK = """async ([png, width, type]) => {
  const image = new Image();
  image.src = 'data:image/png;base64,' + png;
  await image.decode();
  const canvas = Object.assign(document.createElement('canvas'), { width, height: Math.round((image.height * width) / image.width) }), g = canvas.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, 0, 0, canvas.width, canvas.height);
  return [canvas.toDataURL(type, 0.86).split(',')[1], canvas.width, canvas.height];
}"""


def save(p, png, name, width, kind="image/webp"):
    data, w, h = p.evaluate(SHRINK, [base64.b64encode(png).decode(), width, kind])
    (OUT / name).write_bytes(base64.b64decode(data))
    print(name, w, h, (OUT / name).stat().st_size // 1024, "KB")


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    app = serve(HERE.parent / "ui")
    # The picture that chats and search engines show with a link.
    subprocess.run(["node", HERE / "build.mjs"], check=True)
    page = serve(HERE / "out")
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        for language, words in COURSE.items():
            context = browser.new_context(
                locale=language, reduced_motion="reduce", color_scheme="light", device_scale_factor=2, viewport={"width": 1060, "height": 760}
            )
            p = context.new_page()
            p.set_default_timeout(15000)
            p.on("pageerror", lambda e: print("ERROR", e))
            p.add_init_script("if(window.origin!=='null'){localStorage.setItem('lemmahop-device','d');localStorage.setItem('lemmahop-language','" + language + "');localStorage.setItem('lemmahop-theme','day')}")
            p.goto(app)
            p.wait_for_function("!!window.codeEditor")
            p.evaluate(ADD, [words, SCENES])
            p.evaluate("App.go('course', { id: 'v' })")
            p.wait_for_timeout(500)
            # The whole map without the card of the next lesson, which covers a corner of it.
            p.add_style_tag(content="#stopCard { display: none !important }")
            p.keyboard.press("0")
            p.wait_for_timeout(500)
            save(p, p.screenshot(), f"map.{language}.webp", 1200)
            p.set_viewport_size({"width": 900, "height": 1000})
            p.evaluate("App.go('lesson', { course: 'w', lesson: 'w1', fresh: true })")
            p.click("#deck .primary")
            p.wait_for_selector(".codeTask .cm-content")
            p.click(".codeTask .cm-content")
            p.keyboard.press("Control+a")
            p.keyboard.insert_text(CODE)
            p.click("#deck .primary")
            p.wait_for_selector("#lesson :text('ZeroDivisionError')", timeout=30000)
            p.mouse.move(5, 500)
            p.wait_for_timeout(400)
            save(p, p.screenshot(), f"code.{language}.webp", 1100)
            p.set_viewport_size({"width": 1200, "height": 630})
            p.goto(page + ("" if language == "en" else language + "/"))
            p.add_style_tag(content=".play, header nav, .actions { display: none !important } .hero { min-height: 630px !important } .opening { grid-template-columns: 1fr !important; padding-bottom: 0 !important } h1 { font-size: 62px !important; max-width: 17em }")
            p.wait_for_timeout(500)
            save(p, p.screenshot(), f"card.{language}.jpg", 1200, "image/jpeg")
