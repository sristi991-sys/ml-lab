"""Honest mistakes get a specific explanation."""
import pytest
from conftest import read, submit

LR = "linear-regression"
GOOD = read(LR, "solution.py")


def messages(r):
    return " | ".join(t["message"] or "" for t in r["tests"])


@pytest.mark.parametrize("old,new,phrase", [
    ("w -= lr * dw", "w += lr * dw", None),
    ("(2 / n) * np.sum", "2 * np.sum", "divide by n"),
    ("(2 / n) * np.sum", "(1 / n) * np.sum", "factor of 2"),
    ("return w, b", "return w", "Expected 2 return values"),
    ("return w, b", "pass", "returned None"),
    ('raise ValueError("X', 'raise KeyError("X', "KeyError"),
])
def test_linear_feedback(old, new, phrase):
    r = submit(LR, GOOD.replace(old, new))
    assert r["status"] != "accepted"
    if phrase:
        assert phrase in messages(r), messages(r)


@pytest.mark.parametrize("slug,old,new,phrase", [
    ("attention", " / math.sqrt(d_k)", "", "not scaled"),
    ("attention", "math.sqrt(d_k)", "d_k", "square root"),
    ("attention", "scores.masked_fill(~mask", "scores.masked_fill(mask", None),
    ("attention", "if mask is not None:", "if False:", "no effect"),
    ("backprop", "y.reshape(-1, 1)", "y", "broadcast"),
    ("backprop", " * (1 - H ** 2)", "", "skipped the activation"),
    ("kmeans", "return centers, assign_clusters(X, centers)", "return centers, labels", None),
    ("kmeans", "else X[i % len(X)]", "else np.zeros(X.shape[1])", "zero vectors"),
    ("logistic-regression", "np.mean(np.maximum", "np.sum(np.maximum", "Return the mean"),
    ("logistic-regression", "/ n\n", "* 2 / n\n", None),
])
def test_other_feedback(slug, old, new, phrase):
    code = read(slug, "solution.py")
    assert old in code
    r = submit(slug, code.replace(old, new))
    assert r["status"] != "accepted"
    if phrase:
        assert phrase in messages(r), messages(r)


def test_clipped_loss_is_recognised():
    code = read("logistic-regression", "debug/starter.py").replace("p = sigmoid(z)", "p = np.clip(sigmoid(z), 1e-12, 1 - 1e-12)")
    assert "Clipping" in messages(submit("logistic-regression", code))


def test_naive_sigmoid_overflow_is_reported():
    code = read("logistic-regression", "solution.py").replace("def bce", "def sigmoid(z):\n    return 1 / (1 + np.exp(-z))\n\n\ndef bce")
    assert "overflow" in messages(submit("logistic-regression", code))


def test_slow_kmeans_times_out_but_keeps_partial_credit():
    code = read("kmeans", "solution.py") + '''

def assign_clusters(X, centers):
    return np.array([min(range(len(centers)), key=lambda j: float(((x - centers[j]) ** 2).sum())) for x in X])
'''
    r = submit("kmeans", code)
    assert r["status"] == "time_limit"
    assert r["passed"] == r["total"] - 1


def test_mutating_inputs_is_caught():
    code = read("kmeans", "solution.py").replace("    distances =", "    X -= 0.0\n    X += 1e-9\n    distances =", 1)
    assert "modified its input" in messages(submit("kmeans", code))


def test_syntax_error_has_a_line():
    r = submit(LR, "def f(:\n  pass")
    assert (r["status"], r["line"]) == ("compile_error", 1)
