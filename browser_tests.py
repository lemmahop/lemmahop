"""Run every browser test, three at a time. Names as arguments run only those."""
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

files = sorted(p.name for p in Path(__file__).parent.glob("*smoke.py"))
wanted = [f for f in files if not sys.argv[1:] or any(a in f for a in sys.argv[1:])]


def run(name):
    start = time.time()
    r = subprocess.run([sys.executable, name], cwd=Path(__file__).parent, capture_output=True, text=True)
    print(f"{'passed' if not r.returncode else 'FAILED'}  {name}  {time.time() - start:.0f} s", flush=True)
    return "" if not r.returncode else f"\n--- {name}\n{r.stdout}{r.stderr}"


with ThreadPoolExecutor(3) as pool:
    problems = "".join(pool.map(run, wanted))
sys.exit(problems or 0)
