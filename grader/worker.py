"""Runs inside the sandbox. Executes learner code on given inputs, nothing else.

It never receives expected outputs, reference solutions or test names. It reads
one JSON message on stdin and writes one JSON line per call on stdout.
"""
import sys

if len(sys.argv) > 1:  # local mode runs the base interpreter with -S, so add packages by hand
    sys.path[:0] = sys.argv[1].split("|")

import io
import json
import os
import time
import traceback
import warnings


def main():
    channel = os.fdopen(os.dup(1), "w", encoding="utf-8", newline="\n")
    job = json.loads(sys.stdin.read())

    import numpy as np
    from codec import decode, encode
    if job["torch"]:
        import torch
        torch.set_num_threads(1)
    import collections, functools, itertools, math, typing  # noqa: F401  allowed imports, preloaded
    import linecache  # noqa: F401

    args = [[decode(a, tensors=True) for a in c["args"]] for c in job["calls"]]
    kwargs = [{k: decode(a, tensors=True) for k, a in c["kwargs"].items()} for c in job["calls"]]

    def send(msg):
        channel.write(json.dumps(msg) + "\n")
        channel.flush()

    def describe(e):
        line = None
        for f in traceback.extract_tb(e.__traceback__):
            if f.filename == "<submission>":
                line = f.lineno
        return {"type": type(e).__name__, "message": str(e)[:500], "line": line,
                "bases": [c.__name__ for c in type(e).__mro__]}

    send({"ready": True})
    lock_down()

    out = io.StringIO()
    sys.stdout = sys.stderr = out
    env = {"__name__": "submission"}
    try:
        exec(compile(job["code"], "<submission>", "exec"), env)
    except BaseException as e:
        send({"load_error": describe(e), "stdout": out.getvalue()[:4000]})
        return

    for i, call in enumerate(job["calls"]):
        out.seek(0)
        out.truncate()
        before = json.dumps([encode(a) for a in args[i]])
        msg = {"i": i}
        t = time.perf_counter()
        try:
            fn = env.get(call["fn"])
            if not callable(fn):
                raise NameError(f"function {call['fn']} is not defined")
            with warnings.catch_warnings(record=True) as caught:
                warnings.simplefilter("always")
                result = fn(*args[i], **kwargs[i])
            msg["ms"] = round((time.perf_counter() - t) * 1000, 2)
            msg["out"] = encode(result)
            msg["warnings"] = [str(w.message)[:200] for w in caught[:5]]
            msg["mutated"] = json.dumps([encode(a) for a in args[i]]) != before
        except BaseException as e:
            msg["ms"] = round((time.perf_counter() - t) * 1000, 2)
            msg["error"] = describe(e)
        msg["stdout"] = out.getvalue()[:4000]
        send(msg)


def lock_down():
    """Defence in depth. The real boundary is the container (see sandbox.py)."""
    roots = tuple({os.path.normcase(os.path.realpath(p)) for p in
                   [sys.prefix, sys.base_prefix, *sys.path] if p and os.path.isdir(p)})

    def inside(path):
        try:
            return os.path.normcase(os.path.realpath(os.fsdecode(path))).startswith(roots)
        except Exception:
            return False

    deny = ("socket.", "subprocess.", "os.", "shutil.", "winreg.", "ftplib.", "http.", "urllib.",
            "smtplib.", "webbrowser.", "ctypes.dlopen", "ctypes.dlsym", "_winapi.", "msvcrt.",
            "sqlite3.", "pty.", "signal.", "tempfile.", "glob.", "pathlib.")

    def hook(event, a):
        if event == "open":
            mode = a[1] if len(a) > 1 else "r"
            flags = a[2] if len(a) > 2 and isinstance(a[2], int) else 0
            writing = (isinstance(mode, str) and any(c in mode for c in "wax+")) or flags & 3
            if writing or not inside(a[0]):
                raise PermissionError("file access is disabled in the sandbox")
        elif event in ("os.listdir", "os.scandir"):
            if not a or a[0] is None or not inside(a[0]):
                raise PermissionError("file access is disabled in the sandbox")
        elif event.startswith(deny):
            raise PermissionError("system access is disabled in the sandbox")

    sys.addaudithook(hook)


main()
