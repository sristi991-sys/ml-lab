import numpy as np

from grader.cases import Case


def sig(z):
    return np.exp(-np.logaddexp(0, -np.asarray(z, float)))


def losses(z, y):
    return np.logaddexp(0, z) - y * z


def fit(X, y, lr, epochs, scale=None, sign=-1):
    scale = 1 / len(X) if scale is None else scale
    w, b = np.zeros(X.shape[1]), 0.0
    for _ in range(epochs):
        e = sig(X @ w + b) - y
        w, b = w + sign * lr * scale * (X.T @ e), b + sign * lr * scale * e.sum()
    return w, b


def s_case(name, z, **kw):
    return Case(name, "sigmoid", [z], sig(z), outputs=("probabilities",), no_warnings=True, atol=1e-15, mistakes=[
        (sig(-z), "The curve is mirrored. Check the sign of the exponent."),
        ("nonfinite", "exp overflowed to infinity and inf/inf is NaN. Use a different form for each sign of z."),
    ], **kw)


def l_case(name, z, y, **kw):
    v = losses(z, y)
    p = np.clip(sig(z), 1e-15, 1 - 1e-15)
    clipped = [np.mean(-(y * np.log(q) + (1 - y) * np.log(1 - q)))
               for eps in (1e-15, 1e-12, 1e-10, 1e-9, 1e-8, 1e-7) for q in [np.clip(sig(z), eps, 1 - eps)]]
    bad = [(-v.mean(), "The sign is flipped. Cross-entropy is a negative log-likelihood, so it is never below zero.")]
    if len(v) > 1:
        bad.append((v.sum(), "This is the sum over samples. Return the mean."))
    if not np.isclose(clipped[0], v.mean(), rtol=1e-6):
        bad += [(c, "Clipping the probability avoids infinity but reports the wrong loss. Compute it from z.") for c in clipped]
    bad.append(("nonfinite", "A probability rounded to exactly 0 or 1 before the log. Compute the loss from z."))
    return Case(name, "bce_with_logits", [z, y], v.mean(), outputs=("loss",), no_warnings=True, mistakes=bad, **kw)


def t_case(name, X, y, lr, epochs, **kw):
    n = len(X)
    return Case(name, "train_logistic_regression", [X, y], fit(X, y, lr, epochs), {"lr": lr, "epochs": epochs},
                outputs=("w", "b"), mistakes=[
        (fit(X, y, lr, epochs, sign=1), "The parameters moved uphill. Subtract the gradient."),
        (fit(X, y, lr, epochs, scale=1), "The gradient is a sum over samples. Divide by n."),
        (fit(X, y, lr, epochs, scale=2 / n), "There is an extra factor of 2. It belongs to squared error, not cross-entropy."),
    ], **kw)


def cases():
    r = np.random.default_rng(11)
    X = r.normal(size=(120, 3))
    y = (X @ np.array([1.0, -2.0, 0.5]) + r.normal(scale=0.5, size=120) > 0).astype(float)
    return [
        s_case("Sigmoid: ordinary values", np.array([-2.0, 0.0, 3.0]), sample=True),
        s_case("Sigmoid: z = ±1000", np.array([-1000.0, 1000.0]), sample=True),
        l_case("Loss: undecided model", np.array([0.0, 0.0]), np.array([1.0, 0.0]), sample=True),
        t_case("Train: one step", np.array([[1.0, 2.0], [3.0, -1.0]]), np.array([1.0, 0.0]), 0.5, 1, sample=True),
        s_case("Sigmoid: tiny probabilities keep precision", np.array([-40.0, -100.0, -700.0])),
        s_case("Sigmoid: keeps a 2-D shape", r.normal(size=(3, 4))),
        l_case("Loss: random scores", r.normal(size=50) * 3, r.integers(0, 2, 50).astype(float)),
        l_case("Loss: confidently wrong at z = 40", np.array([40.0]), np.array([0.0])),
        l_case("Loss: confidently wrong at z = ±1000", np.array([1000.0, -1000.0]), np.array([0.0, 1.0])),
        l_case("Loss: confidently right", np.array([800.0, -800.0]), np.array([1.0, 0.0])),
        t_case("Train: three features", X, y, 0.3, 200),
        t_case("Train: large feature values", X * 400, y, 1.0, 20),
        t_case("Train: only one class", X[:20], np.ones(20), 0.1, 50),
    ]
