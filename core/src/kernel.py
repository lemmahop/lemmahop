# Runs Python for lessons and notebooks on this computer. One JSON line comes in,
# one goes out. Before it takes any code it gives up its own rights: no network, no
# files except its own folder. A lesson is written by a model, and learners make
# mistakes, so neither should be able to reach anything else.
import ast
import base64
import io
import json
import os
import sys
import traceback
import types


def fence_linux(read, write):
    """Landlock for files, seccomp for sockets. Both stay for good and are inherited."""
    import ctypes
    import platform
    import struct

    libc = ctypes.CDLL(None, use_errno=True)
    syscall = libc.syscall
    syscall.restype = ctypes.c_long
    level = syscall(ctypes.c_long(444), None, ctypes.c_size_t(0), ctypes.c_uint(1))
    if level < 1:
        return
    rights = (1 << 13) - 1
    for since, bit in ((2, 13), (3, 14), (5, 15)):
        rights |= (level >= since) << bit
    # Files, then network from level 4, then signals and abstract sockets from level 6.
    words = [rights] + ([3] if level >= 4 else []) + ([3] if level >= 6 else [])
    rules = struct.pack("=%dQ" % len(words), *words)
    ruleset = syscall(ctypes.c_long(444), rules, ctypes.c_size_t(len(rules)), ctypes.c_uint(0))
    if ruleset < 0:
        return
    look, on_file = 0b1101, 0b111 | 1 << 14 | 1 << 15
    for places, wanted in ((read, look), (write, rights)):
        for place in places:
            try:
                handle = os.open(place, os.O_PATH | os.O_CLOEXEC)
            except OSError:
                continue
            allowed = wanted & rights & (rights if os.path.isdir(place) else on_file)
            rule = struct.pack("=Qi", allowed, handle)
            syscall(ctypes.c_long(445), ctypes.c_int(ruleset), ctypes.c_int(1), rule, ctypes.c_uint(0))
            os.close(handle)
    prctl = libc.prctl
    zero = ctypes.c_ulong(0)
    prctl(ctypes.c_int(38), ctypes.c_ulong(1), zero, zero, zero)
    if syscall(ctypes.c_long(446), ctypes.c_int(ruleset), ctypes.c_uint(0)):
        return
    os.close(ruleset)
    # socket, io_uring_setup, ptrace, process_vm_readv and process_vm_writev
    kinds = {
        "x86_64": (0xC000003E, (41, 425, 101, 310, 311)),
        "aarch64": (0xC00000B7, (198, 425, 117, 270, 271)),
    }
    machine, calls = kinds[platform.machine()]
    # Every check jumps to the last line, which says no. Jumps count from the next line.
    end = 5 + len(calls)
    code = [
        (0x20, 0, 0, 4),
        (0x15, 0, end - 2, machine),
        (0x20, 0, 0, 0),
        (0x35, end - 4, 0, 0x40000000),
        *((0x15, end - 5 - i, 0, nr) for i, nr in enumerate(calls)),
        (0x06, 0, 0, 0x7FFF0000),
        (0x06, 0, 0, 0x00050001),
    ]
    raw = b"".join(struct.pack("=HBBI", *line) for line in code)
    held = ctypes.create_string_buffer(raw)

    class Program(ctypes.Structure):
        _fields_ = [("len", ctypes.c_ushort), ("filter", ctypes.c_void_p)]

    program = Program(len(code), ctypes.addressof(held))
    prctl(ctypes.c_int(22), ctypes.c_ulong(2), ctypes.byref(program), zero, zero)


def fenced(outside, port):
    """Believes nothing: tries to get out and reports whether that failed."""
    import socket

    def fails(action):
        try:
            action()
        except OSError:
            return True
        return False

    def write():
        with open(os.path.join(outside, "fence-test"), "w") as f:
            f.write("open")

    def read():
        with open(os.path.join(outside, "fence-read")) as f:
            f.read()

    def connect():
        socket.create_connection(("127.0.0.1", port), 2).close()

    return fails(write) and fails(read) and fails(connect)


class Tail(io.TextIOBase):
    """Keeps the end of what is printed."""

    def __init__(self):
        self.text = ""

    def writable(self):
        return True

    def write(self, text):
        self.text = (self.text + text)[-16000:]
        return len(text)


def plot():
    if "matplotlib.pyplot" not in sys.modules:
        return ""
    import matplotlib.pyplot as plt

    if not plt.get_fignums():
        return ""
    stream = io.BytesIO()
    plt.gcf().savefig(stream, format="png", dpi=96, bbox_inches="tight")
    plt.close("all")
    return base64.b64encode(stream.getvalue()).decode("ascii")


def execute(code, space):
    out = Tail()
    sys.stdout = sys.stderr = out
    try:
        tree = ast.parse(code, "<exec>")
        last = None
        if tree.body and isinstance(tree.body[-1], ast.Expr) and not code.rstrip().endswith(";"):
            last = ast.Expression(tree.body.pop().value)
        exec(compile(tree, "<exec>", "exec"), space)
        if last is not None:
            value = eval(compile(last, "<exec>", "eval"), space)
            if value is not None:
                print(value)
        return {"text": out.text, "png": plot()}
    except BaseException as error:
        # Frames before the learner's own code mean nothing to them.
        rows = error.__traceback__
        while rows and rows.tb_frame.f_code.co_filename != "<exec>":
            rows = rows.tb_next
        text = "".join(traceback.format_exception(type(error), error, rows))
        return {"error": (out.text + text)[-16000:]}


def main():
    setup = json.loads(sys.argv[1])
    # Only this program talks to the app. Code cannot print into the conversation.
    commands = os.fdopen(os.dup(0), "rb")
    answers = os.fdopen(os.dup(1), "wb")
    nothing = os.open(os.devnull, os.O_RDWR)
    for n in (0, 1, 2):
        os.dup2(nothing, n)

    def say(value):
        answers.write(json.dumps(value).encode() + b"\n")
        answers.flush()

    # When memory runs out, this program goes first and not the desktop.
    try:
        with open("/proc/self/oom_score_adj", "w") as f:
            f.write("1000")
    except OSError:
        pass
    if setup.get("landlock"):
        try:
            fence_linux(setup["read"], setup["write"])
        except Exception:
            pass
    os.chdir(setup["work"])
    say({"ready": True, "fenced": fenced(setup["outside"], setup["port"])})
    # A module of its own, so nothing in here gets in the way of the learner's names.
    module = types.ModuleType("__main__")
    kept.append(sys.modules["__main__"])
    sys.modules["__main__"] = module
    sys.argv = [""]
    for line in commands:
        say(execute(json.loads(line)["code"], module.__dict__))


kept = []
main()
