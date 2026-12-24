"""Updates: two channels, only what changed since this version, nothing without a click, quiet when offline."""
import english
import shutil
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{server.server_port}/"
# The desktop app in the place of a browser. window.offers holds what GitHub has.
APP = """(()=>{
  const app = JSON.parse(sessionStorage.app || '{"version":"0.2.0","channel":"stable","build":300,"updates":true}');
  window.calls = []; window.broken = false;
  window.offers = JSON.parse(sessionStorage.offers || '{}');
  class Channel { constructor(){ window.lastChannel = this } }
  window.__TAURI__ = { core: { Channel, invoke: async (cmd, data) => {
    if (/^(app|update)_/.test(cmd)) calls.push(data?.channel ? cmd + ' ' + data.channel : cmd);
    if (cmd === 'app_version') return app;
    if (cmd === 'update_check') { if (broken) throw 'GitHub could not be reached. Check your connection.'; return offers[data.channel] || null }
    if (cmd === 'update_install') return new Promise((ok, no) => (window.finish = { ok, no }));
    if (cmd === 'identity') return data.action === 'bundled' ? false : 'none';
    return null } } };
})()"""


def start(browser, app="", offers="", width=900, tauri=True):
    p = browser.new_context(reduced_motion="reduce", viewport={"width": width, "height": 800}).new_page()
    p.set_default_timeout(30000)
    p.errors = []
    p.on("pageerror", lambda e: p.errors.append(str(e)))
    p.clock.install()
    p.goto(URL)
    p.evaluate("([a,o])=>{ if(a) sessionStorage.app=a; if(o) sessionStorage.offers=o }", [app, offers])
    if tauri:
        p.add_init_script(APP)
    p.reload()
    p.evaluate("Updates.ready")
    return p


def settings(p):
    p.click("#gear")
    p.click("#updateSettings")
    p.wait_for_selector("#updates[open]")


RELEASE = '{"stable":{"version":"0.3.0","build":340,"changes":[[340,"Newest thing"],[320,"Older thing"],[290,"You have this"]]}}'
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))

    # A browser has nothing to update.
    p = start(browser, tauri=False)
    p.click("#gear")
    assert p.is_hidden("#updateSettings") and p.is_hidden(".updateLine")

    # It looks by itself after the start and says so in one line.
    p = start(browser, offers=RELEASE, width=390)
    assert p.is_hidden(".updateLine") and p.evaluate("calls") == ["app_version"]
    p.clock.run_for(5000)
    p.wait_for_selector(".updateLine:has-text('Lemmahop 0.3.0 is ready.')")
    assert p.evaluate("calls") == ["app_version", "update_check stable"]
    assert p.evaluate("document.documentElement.scrollWidth") <= 390
    p.click(".updateLine button:text-is('What is new')")
    text = p.inner_text("#updates")
    assert "This is Lemmahop 0.2.0." in text and "Newest thing" in text and "Older thing" in text and "You have this" not in text, text
    assert "update_install" not in p.evaluate("calls")
    # Put off: the line is gone, also after a restart. The settings still offer it.
    p.keyboard.press("Escape")
    assert p.evaluate("document.activeElement.textContent") == "What is new"
    p.click(".updateLine button:text-is('Later')")
    p.reload()
    p.clock.run_for(5000)
    p.wait_for_function("calls.length === 2")
    assert p.is_hidden(".updateLine")
    settings(p)
    p.click("#updates button:text-is('Update and restart')")
    p.evaluate("lastChannel.onmessage({loaded: 30e6, total: 120e6})")
    assert "30 of 120 MB" in p.inner_text("#updates") and p.is_disabled("#channel")
    p.evaluate("lastChannel.onmessage({loaded: 120e6, total: 120e6})")
    assert "starts again in a moment" in p.inner_text("#updates")
    # The reason of a failure is shown, and it can be repeated.
    p.evaluate("finish.no('The download is not signed by Lemmahop, so it was not installed.')")
    p.wait_for_selector("#updates .notice:has-text('not signed')")
    p.click("#updates button:text-is('Try again')")
    p.wait_for_selector("#updates progress")
    assert p.evaluate("calls.filter(x => x === 'update_install').length") == 2
    assert not p.errors, p.errors

    # The other channel, chosen once.
    p = start(browser, offers='{"preview":{"version":"0.2.1-preview.312","build":312,"changes":[[312,"Just made"]]}}')
    settings(p)
    p.wait_for_selector("#updates:has-text('You have the newest version.')")
    p.click("#updates summary")
    p.wait_for_selector("#updates pre:has-text('Pyodide')")
    p.select_option("#channel", "preview")
    p.wait_for_selector("#updates h3:text-is('Preview 312 is ready')")
    assert "Just made" in p.inner_text("#updates .news")
    p.reload()
    p.clock.run_for(5000)
    p.wait_for_selector(".updateLine:has-text('Preview 312')")
    assert not p.errors, p.errors

    # Back to releases: a preview is ahead and waits for the next one.
    p = start(browser, app='{"version":"0.2.1-preview.312","channel":"preview","build":312,"updates":true}')
    settings(p)
    assert p.input_value("#channel") == "preview" and "This is Lemmahop Preview 312." in p.inner_text("#updates")
    p.select_option("#channel", "stable")
    p.wait_for_selector("#updates:has-text('newer than the last release')")

    # Offline: silent by itself, but an answer to whoever asks.
    p.evaluate("broken = true")
    p.keyboard.press("Escape")
    p.clock.run_for(5 * 3600000)
    assert p.evaluate("calls.length") > 3 and p.is_hidden(".updateLine")
    settings(p)
    p.wait_for_selector("#updates .notice:has-text('could not be reached')")
    # Whoever does not want it to look is left alone.
    p.uncheck("#updates input[type=checkbox]")
    p.reload()
    p.clock.run_for(5 * 3600000)
    assert p.evaluate("calls") == ["app_version"]
    assert not p.errors, p.errors

    # Built from source.
    p = start(browser, app='{"version":"0.2.0","channel":"stable","build":null,"updates":false}')
    p.clock.run_for(5000)
    settings(p)
    assert "built from the source code" in p.inner_text("#updates") and not p.locator("#channel").count()
    assert p.evaluate("calls") == ["app_version"] and not p.errors, p.errors
print("Updates passed")
