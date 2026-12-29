"""Trusted side of the grader.

stdin:  {"slug", "code", "mode": "run"|"submit"} for built-in challenges, or
        {"custom": {fn, solution, cases, tol, arrays}, "code", "mode"} for ones hosts write.
stdout: one JSON verdict.
"""
import importlib.util
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import numpy as np  # noqa: E402

from grader import policy, sandbox  # noqa: E402
from grader.cases import Case, judge_output  # noqa: E402
from grader.codec import Tensor, decode, encode_arg  # noqa: E402


def load_cases(slug):
    """Returns (meta, cases). A debug exercise reuses its parent's cases."""
    base = slug.removeprefix("debug-")
    folder = ROOT / "challenges" / base.replace("-", "_")
    if not base.replace("-", "").isalnum() or not (folder / "grader.py").is_file():
        raise ValueError("unknown challenge")
    meta = json.loads((folder / "meta.json").read_text("utf-8"))
    spec = importlib.util.spec_from_file_location("grader_" + folder.name, folder / "grader.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return meta, module.cases()


def preview(v):
    if isinstance(v, Tensor):
        v = v.a
    if isinstance(v, np.generic):
        v = v.item()
    if isinstance(v, tuple):
        return "(" + ", ".join(preview(x) for x in v) + ")"
    s = np.array2string(v, precision=4, threshold=24, separator=", ") \
        if isinstance(v, np.ndarray) else (f"{v:.6g}" if isinstance(v, float) else repr(v))
    return s if len(s) < 600 else s[:600] + " …"


def fail(status, message, line=None, total=0):
    return {"status": status, "score": 0, "passed": 0, "total": total, "message": message, "line": line, "tests": []}


def grade(code, cases, *, torch=False, forbidden=(), seconds=5.0, memory_mb=768, mode="submit"):
    problem = policy.check(code, torch=torch, forbidden=forbidden)
    if problem:
        return fail(problem["kind"], problem["message"], problem["line"], len(cases))
    if mode == "run":
        cases = [c for c in cases if c.sample]
    calls = [{"fn": c.fn, "args": [encode_arg(a) for a in c.args],
              "kwargs": {k: encode_arg(v) for k, v in c.kwargs.items()}} for c in cases]
    messages, status = sandbox.run(code, calls, torch=torch, seconds=seconds, memory_mb=memory_mb)

    for m in messages:
        if isinstance(m.get("load_error"), dict):
            e = m["load_error"]
            out = fail("runtime_error", f"{e.get('type')}: {e.get('message')}", e.get("line"), len(cases))
            out["stdout"] = m.get("stdout", "")
            return out

    by_index = {}
    for m in messages:
        if isinstance(m.get("i"), int):
            by_index.setdefault(m["i"], m)

    tests, stopped = [], False
    for i, case in enumerate(cases):
        t = {"name": case.name, "sample": case.sample, "status": "passed", "message": None, "ms": None}
        tests.append(t)
        m = by_index.get(i)
        if m is None:
            if stopped:
                t.update(status="skipped", message="Not reached.")
            elif status == "timeout":
                t.update(status="timeout", message=f"Went over the {seconds:g} s limit. Look for a Python loop "
                                                   "that NumPy could do in one operation.")
            else:
                t.update(status="error", message="The process stopped here, usually from running out of memory.")
            stopped = True
            continue
        try:
            _judge_one(case, m, t)
        except Exception:
            t.update(status="failed", message="The returned value could not be read.")
    passed = sum(t["status"] == "passed" for t in tests)
    bad = next((t for t in tests if t["status"] != "passed"), None)
    verdict = "accepted" if bad is None else \
        {"failed": "wrong_answer", "error": "runtime_error", "timeout": "time_limit"}.get(bad["status"], "wrong_answer")
    return {"status": verdict, "score": int(100 * passed / len(tests)) if tests else 0, "passed": passed,
            "total": len(tests), "message": bad and f"{bad['name']}: {bad['message']}", "line": bad and bad.get("line"),
            "ms": round(sum(t["ms"] or 0 for t in tests), 1), "tests": tests}


def _judge_one(case, m, t):
    t["ms"] = m.get("ms") if isinstance(m.get("ms"), (int, float)) else None
    if case.sample:  # hidden inputs must not leak through prints, values or exception text
        t["stdout"] = str(m.get("stdout", ""))
        t["input"] = ", ".join([preview(a) for a in case.args] + [f"{k}={preview(v)}" for k, v in case.kwargs.items()])
        t["expected"] = f"raises {case.raises}" if case.raises else preview(case.expected) if case.expected is not None else None
    err = m.get("error")
    if err:
        if case.raises and case.raises in err.get("bases", []):
            return
        text = err.get("type", "Error") + (f": {err.get('message')}" if case.sample else "")
        t.update(status="error", line=err.get("line"),
                 message=text + (f" (line {err['line']})" if err.get("line") else "")
                 + (f". {case.error_hint}" if case.error_hint else ""))
        return
    out = decode(m["out"])
    if case.sample:
        t["got"] = preview(out)
    if case.raises:
        t.update(status="failed", message=f"This input is invalid, so the function should raise {case.raises}.")
        return
    message = judge_output(out, case)
    if message is None and m.get("mutated"):
        message = "The values are right, but your code modified its input arrays. Work on a copy."
    if message is None and case.no_warnings and m.get("warnings"):
        message = f"The value is right, but NumPy warned \"{m['warnings'][0]}\". Rearrange the formula so it never overflows."
    if message:
        t.update(status="failed", message=message)


def custom_cases(spec, *, seconds=5.0):
    """Expected outputs come from the host's own solution, which is untrusted too, so it runs sandboxed."""
    def conv(v):
        return np.array(v, dtype=float) if spec.get("arrays") and isinstance(v, list) else v
    cases = [Case(name=str(c["name"]), fn=spec["fn"], args=[conv(a) for a in c["args"]], sample=bool(c.get("sample")),
                  rtol=spec["tol"], atol=spec["tol"]) for c in spec["cases"]]
    problem = policy.check(spec["solution"])
    if problem:
        return None, f"Reference solution, line {problem['line']}: {problem['message']}"
    calls = [{"fn": c.fn, "args": [encode_arg(a) for a in c.args], "kwargs": {}} for c in cases]
    messages, status = sandbox.run(spec["solution"], calls, seconds=seconds)
    got = {m["i"]: m for m in messages if isinstance(m.get("i"), int)}
    for m in messages:
        if "load_error" in m:
            return None, f"Reference solution failed to load: {m['load_error']['message']}"
    for i, c in enumerate(cases):
        m = got.get(i)
        if m is None:
            return None, f"Reference solution did not finish test \"{c.name}\" ({status})."
        if "error" in m:
            return None, f"Reference solution raised {m['error']['type']} on test \"{c.name}\": {m['error']['message']}"
        c.expected = decode(m["out"])
        if isinstance(c.expected, tuple):
            c.outputs = tuple(f"output {j + 1}" for j in range(len(c.expected)))
        try:
            for part in (c.expected if isinstance(c.expected, tuple) else [c.expected]):
                if not np.all(np.isfinite(np.asarray(part, dtype=float))):
                    raise ValueError
        except (TypeError, ValueError):
            return None, f"Reference solution must return finite numbers or arrays (test \"{c.name}\")."
    return cases, None


def handle(req):
    mode = "run" if req.get("mode") == "run" else "submit"
    if "custom" in req:
        cases, error = custom_cases(req["custom"])
        if error:
            return fail("judge_error", error)
        return grade(req["code"], cases, mode=mode)
    meta, cases = load_cases(req["slug"])
    return grade(req["code"], cases, torch=meta.get("torch", False), forbidden=meta.get("forbidden", []),
                 seconds=meta.get("seconds", 5), memory_mb=meta.get("memory_mb", 768), mode=mode)


if __name__ == "__main__":
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    print(json.dumps(handle(json.loads(sys.stdin.read()))))
