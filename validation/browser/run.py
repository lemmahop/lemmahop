"""Run every browser test, three at a time. Names as arguments run only those.

With --slow they run as on a busy computer. That finds tests that only pass when nothing
gets in between, before they fail on GitHub."""
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

here = Path(__file__).parent
files = sorted(p.name for p in here.glob("*smoke.py"))
names = [a for a in sys.argv[1:] if a != "--slow"]
slow = [here / "slow.py"] if "--slow" in sys.argv else []
wanted = [f for f in files if not names or any(a in f for a in names)]


def run(name):
    start = time.time()
    r = subprocess.run([sys.executable, *slow, here / name], cwd=here.parents[1], capture_output=True, text=True)
    print(f"{'passed' if not r.returncode else 'FAILED'}  {name}  {time.time() - start:.0f} s", flush=True)
    return "" if not r.returncode else f"\n--- {name}\n{r.stdout}{r.stderr}"


with ThreadPoolExecutor(3) as pool:
    problems = "".join(pool.map(run, wanted))
sys.exit(problems or 0)
