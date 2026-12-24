"""Takes the picture of the Windows installer from the start page: pnpm run build:ui && python3 bundle/installer.py

The installer reads only BMP. It shows 164 x 314 points, and twice that is sharp on every screen."""
import base64
import shutil
import struct
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parents[1]
W, H = 328, 628
# The lake of the start page on its own, as rows of blue, green and red from the bottom to the top.
PICTURE = """async ([w, h]) => {
  const lake = document.querySelector('.hero canvas[aria-label]');
  document.body.append(lake);
  lake.style.cssText = `position:fixed;inset:0 auto auto 0;width:${w}px;height:${h}px;max-width:none;max-height:none`;
  dispatchEvent(new Event('resize'));
  await new Promise((done) => setTimeout(done, 500));
  const { data } = lake.getContext('2d').getImageData(0, 0, w, h);
  let rows = '';
  for (let y = h - 1; y >= 0; y--) for (let x = 0; x < w; x++) for (const c of [2, 1, 0]) rows += String.fromCharCode(data[(y * w + x) * 4 + c]);
  return btoa(rows);
}"""


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=ROOT / "ui"))
Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    page = browser.new_page(color_scheme="light", reduced_motion="reduce")
    page.goto(f"http://127.0.0.1:{server.server_port}/")
    page.wait_for_selector(".hero canvas[aria-label]")
    rows = base64.b64decode(page.evaluate(PICTURE, [W, H]))
    browser.close()
assert len(rows) == W * H * 3 and W % 4 == 0
head = struct.pack("<2sIHHI", b"BM", 54 + len(rows), 0, 0, 54) + struct.pack("<IiiHHIIiiII", 40, W, H, 1, 24, 0, len(rows), 3780, 3780, 0, 0)
(ROOT / "src-tauri/icons/installer.bmp").write_bytes(head + rows)
