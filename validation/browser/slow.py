"""Run one test as on a busy computer: the page computes slower, and time passes between the steps."""
import runpy
import sys
from playwright.sync_api import Browser, BrowserContext, BrowserType

launch = BrowserType.launch
BrowserType.launch = lambda self, **options: launch(self, slow_mo=120, **options)


def slowed(new_page):
    def make(self, **options):
        page = new_page(self, **options)
        page.context.new_cdp_session(page).send("Emulation.setCPUThrottlingRate", {"rate": 4})
        return page
    return make


for owner in (Browser, BrowserContext):
    owner.new_page = slowed(owner.new_page)
sys.argv = sys.argv[1:]
runpy.run_path(sys.argv[0], run_name="__main__")
