"""How a challenge describes its tests.

A Case knows the right answer and, just as importantly, the answers that common
bugs produce. When an output matches a known mistake, the learner is told which
mistake it was instead of just "wrong answer".
"""
from dataclasses import dataclass, field
from typing import Any, Callable

import numpy as np


@dataclass
class Case:
    name: str
    fn: str
    args: list
    expected: Any = None
    kwargs: dict = field(default_factory=dict)
    sample: bool = False
    raises: str | None = None
    check: Callable | None = None          # check(output) -> None or a message
    mistakes: list = field(default_factory=list)   # [(wrong_output, explanation)]
    outputs: tuple = ("result",)           # names used in messages
    rtol: float = 1e-6
    atol: float = 1e-8
    no_warnings: bool = False
    error_hint: str | None = None          # added when the code raises unexpectedly


def as_parts(v, n):
    if n == 1:
        return [v]
    if isinstance(v, (tuple, list)):
        return list(v)
    return None


def close(a, b, rtol, atol):
    try:
        a, b = np.asarray(a, dtype=float), np.asarray(b, dtype=float)
    except (TypeError, ValueError):
        return False
    return a.shape == b.shape and np.allclose(a, b, rtol=rtol, atol=atol, equal_nan=False)


def _same(out, want, case):
    n = len(case.outputs)
    a, b = as_parts(out, n), as_parts(want, n)
    return a is not None and len(a) == n and all(close(x, y, case.rtol, case.atol) for x, y in zip(a, b))


def judge_output(out, case):
    """None when correct, otherwise a specific explanation."""
    if case.check:
        return case.check(out)
    n = len(case.outputs)
    parts = as_parts(out, n)
    if out is None:
        return "The function returned None. Check that every path ends with a return statement."
    if parts is None or len(parts) != n:
        return f"Expected {n} return values: ({', '.join(case.outputs)})."
    if _same(out, case.expected, case):
        return None
    for name, got, want in zip(case.outputs, parts, as_parts(case.expected, n)):
        want = np.asarray(want, dtype=float)
        try:
            got = np.asarray(got, dtype=float)
        except (TypeError, ValueError):
            return f"`{name}` should be numeric."
        if got.shape != want.shape:
            return f"`{name}` has shape {got.shape}, expected {want.shape}."
        if not np.all(np.isfinite(got)) and np.all(np.isfinite(want)):
            hint = next((m for w, m in case.mistakes if isinstance(w, str) and w == "nonfinite"), None)
            return f"`{name}` contains NaN or infinity." + (f" {hint}" if hint else "")
    for wrong, message in case.mistakes:
        if not isinstance(wrong, str) and _same(out, wrong, case):
            return message
    for name, got, want in zip(case.outputs, parts, as_parts(case.expected, n)):
        if not close(got, want, case.rtol, case.atol):
            gap = float(np.max(np.abs(np.asarray(got, float) - np.asarray(want, float))))
            return f"`{name}` differs from the reference by up to {gap:.3g}."
    return "Output does not match the reference."
