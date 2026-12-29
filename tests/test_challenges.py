"""Every built-in challenge: the solution passes, the starter and the planted bug do not."""
import numpy as np
import pytest
import torch
from conftest import SLUGS, read, solution, submit


@pytest.mark.parametrize("slug", SLUGS)
def test_reference_solution_is_accepted(slug):
    r = submit(slug, read(slug, "solution.py"))
    assert r["status"] == "accepted", r
    assert r["score"] == 100


@pytest.mark.parametrize("slug", SLUGS)
def test_starter_is_not_accepted(slug):
    assert submit(slug, read(slug, "starter.py"))["status"] != "accepted"


@pytest.mark.parametrize("slug,phrase", [
    ("linear-regression", "uphill"),
    ("kmeans", "no points"),
    ("logistic-regression", "rounded to exactly 0 or 1"),
    ("backprop", "should be 1 - tanh(Z)**2"),
    ("attention", "wrong dimension"),
])
def test_planted_bug_is_named(slug, phrase):
    r = submit("debug-" + slug, read(slug, "debug/starter.py"))
    assert r["status"] != "accepted"
    assert any(phrase in (t["message"] or "") for t in r["tests"]), r["tests"]


def test_debug_attention_bug_hides_from_the_samples():
    r = submit("attention", read("attention", "debug/starter.py"), mode="run")
    assert r["status"] == "accepted"


def _net(seed, n=6, d=3, h=4):
    r = np.random.default_rng(seed)
    return [r.normal(size=(n, d)), r.normal(size=n), r.normal(size=(d, h)), r.normal(size=h),
            r.normal(size=(h, 1)), r.normal(size=1)]


def test_backprop_matches_autograd():
    f = solution("backprop").loss_and_grads
    a = _net(0)
    X, y = torch.tensor(a[0]), torch.tensor(a[1])
    p = [torch.tensor(v, requires_grad=True) for v in a[2:]]
    loss = (((torch.tanh(X @ p[0] + p[1]) @ p[2] + p[3]).squeeze(1) - y) ** 2).mean()
    loss.backward()
    out = f(*a)
    assert np.isclose(out[0], loss.item())
    for mine, theirs in zip(out[1:], p):
        np.testing.assert_allclose(mine, theirs.grad.numpy(), rtol=1e-10)


def test_backprop_matches_finite_differences():
    f = solution("backprop").loss_and_grads
    a = _net(1)
    grads = f(*a)[1:]
    for k, g in enumerate(grads):
        for idx in np.ndindex(g.shape):
            up, down = [[v.copy() for v in a] for _ in range(2)]
            up[k + 2][idx] += 1e-5
            down[k + 2][idx] -= 1e-5
            assert np.isclose((f(*up)[0] - f(*down)[0]) / 2e-5, g[idx], rtol=1e-5, atol=1e-8)


def test_attention_matches_pytorch():
    Q, K, V = (torch.randn(2, 4, 8) for _ in range(3))
    mask = torch.ones(4, 4, dtype=torch.bool).tril()
    for m in (None, mask):
        out, w = solution("attention").attention(Q, K, V, m)
        torch.testing.assert_close(out, torch.nn.functional.scaled_dot_product_attention(Q, K, V, m))
        torch.testing.assert_close(w.sum(-1), torch.ones(2, 4))


def test_logistic_loss_and_gradient_match_pytorch():
    m = solution("logistic-regression")
    r = np.random.default_rng(2)
    z, y = r.normal(size=30) * 50, r.integers(0, 2, 30).astype(float)
    want = torch.nn.functional.binary_cross_entropy_with_logits(torch.tensor(z), torch.tensor(y)).item()
    assert np.isclose(m.bce_with_logits(z, y), want)
    X = r.normal(size=(30, 2))
    w = torch.zeros(2, dtype=torch.float64, requires_grad=True)
    torch.nn.functional.binary_cross_entropy_with_logits(torch.tensor(X) @ w, torch.tensor(y)).backward()
    np.testing.assert_allclose(m.train_logistic_regression(X, y, 1.0, 1)[0], -w.grad.numpy())


def test_kmeans_never_increases_inertia():
    m = solution("kmeans")
    X = np.random.default_rng(4).normal(size=(200, 2))
    C = X[:4].copy()
    last = np.inf
    for _ in range(15):
        labels = m.assign_clusters(X, C)
        J = ((X - C[labels]) ** 2).sum()
        assert J <= last + 1e-9
        last, C = J, m.update_centers(X, labels, 4)


def test_linear_regression_agrees_with_least_squares():
    r = np.random.default_rng(6)
    x = r.normal(size=50)
    y = 3 * x - 1 + r.normal(size=50)
    np.testing.assert_allclose(solution("linear-regression").train_linear_regression(x, y, 0.1, 3000), np.polyfit(x, y, 1), rtol=1e-6)
