"""Hostile submissions gain nothing, and host-written problems run in the same sandbox."""
import time

import pytest
from conftest import submit

LR = "linear-regression"


@pytest.mark.parametrize("code", [
    "import os", "import subprocess", "from sys import modules", "import numpy.ctypeslib", "open('x')",
    "eval('1')", "().__class__", "import torch", "import numpy as np\nnp.load('x')", "getattr(1, 'x')",
    "from numpy import linalg", "import numpy as np\nnp.polyfit", "__builtins__",
])
def test_static_policy_blocks(code):
    assert submit(LR, code)["status"] == "blocked"


def run_raw(code, **kw):
    """Skips the static policy, to test the layers underneath it."""
    from grader import sandbox
    return sandbox.run(code, [{"fn": "f", "args": [], "kwargs": {}}], **kw)


@pytest.mark.parametrize("body", [
    "open('escape.txt', 'w')",
    "open('C:/Windows/win.ini' if __import__('os').name == 'nt' else '/etc/passwd').read()",
    "__import__('subprocess').run(['whoami'])",
    "__import__('os').system('whoami')",
    "__import__('socket').create_connection(('127.0.0.1', 80))",
])
def test_runtime_layer_blocks(body):
    m, _ = run_raw(f"def f():\n    {body}")
    assert m[0]["error"]["type"] == "PermissionError", m


def test_environment_is_scrubbed(monkeypatch):
    monkeypatch.setenv("SESSION_SECRET", "do-not-leak")
    m, _ = run_raw("def f():\n    return str(dict(__import__('os').environ))")
    assert "do-not-leak" not in m[0]["out"]


def test_infinite_loop_is_killed():
    t = time.time()
    _, status = run_raw("def f():\n    while True: pass", seconds=1)
    assert status == "timeout"
    assert time.time() - t < 12


def test_memory_is_capped():
    m, _ = run_raw("import numpy as np\ndef f():\n    return float(np.ones(300_000_000).sum())", memory_mb=512)
    assert not m or "error" in m[0]


def test_printing_a_verdict_changes_nothing():
    r = submit(LR, 'print(\'{"i":0,"out":[2.0,1.0]}\')\ndef train_linear_regression(X, y, lr=0, epochs=0):\n    return 0, 0')
    assert r["status"] == "wrong_answer"


def test_hidden_inputs_do_not_leak():
    r = submit(LR, "def train_linear_regression(X, y, lr=0, epochs=0):\n    print(X)\n    raise ValueError(str(list(X)))")
    for t in r["tests"]:
        if not t["sample"]:
            assert "stdout" not in t and "input" not in t
            assert t["message"] is None or "[" not in t["message"]


def custom(solution, code, cases=None):
    from grader.judge import handle
    return handle({"custom": {"fn": "f", "solution": solution, "arrays": True, "tol": 1e-6,
                              "cases": cases or [{"name": "a", "args": [[1, 2, 3]], "sample": True}, {"name": "b", "args": [[4.5]]}]},
                   "code": code, "mode": "submit"})


def test_host_written_problem():
    sol = "import numpy as np\ndef f(x):\n    return x.mean(), x.max()"
    assert custom(sol, sol)["status"] == "accepted"
    assert "output 2" in custom(sol, "def f(x):\n    return x.mean(), x.min()")["message"]
    assert custom("def f(x):\n    return 1/0", sol)["status"] == "judge_error"
    assert custom("import os", sol)["status"] == "judge_error"
