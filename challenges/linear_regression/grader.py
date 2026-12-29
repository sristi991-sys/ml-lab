import numpy as np

from grader.cases import Case


def fit(X, y, lr, epochs, *, scale=None, sign=-1, sequential=False):
    """Reference trainer, with switches that reproduce common bugs."""
    X, y = np.asarray(X, float), np.asarray(y, float)
    scale = 2 / len(X) if scale is None else scale
    w = b = 0.0
    for _ in range(epochs):
        e = w * X + b - y
        dw = scale * np.sum(e * X)
        if sequential:
            w += sign * lr * dw
            b += sign * lr * scale * np.sum(w * X + b - y)
        else:
            w, b = w + sign * lr * dw, b + sign * lr * scale * np.sum(e)
    return w, b


def case(name, X, y, lr=0.01, epochs=1000, **kw):
    n = len(X)
    few = epochs <= 5
    mistakes = [
        (fit(X, y, lr, epochs, sign=1), "The parameters moved uphill. The gradient points toward higher loss, so subtract it."),
        (fit(X, y, lr, epochs, scale=2), "The gradient is a sum over samples. The loss is a mean, so divide by n."),
        (fit(X, y, lr, epochs, scale=1 / n), "The gradient is half the size it should be. Differentiating the square gives a factor of 2."),
        (fit(X, y, lr, epochs, scale=1), "The gradient is missing the factor 2/n."),
        (fit(X, y, lr, epochs, sequential=True), "The bias gradient used the already updated weight. Compute both gradients first, then update."),
        ((0.0, 0.0), "The parameters never left zero. Check that the update runs inside the loop."),
    ] if few else [("nonfinite", "Training diverged. Check the sign and the scale of the update.")]
    return Case(name, "train_linear_regression", [X, y], fit(X, y, lr, epochs), {"lr": lr, "epochs": epochs},
                outputs=("w", "b"), rtol=1e-6, mistakes=mistakes, **kw)


def cases():
    r = np.random.default_rng(7)
    x5 = np.array([1, 2, 3, 4, 5])
    big = r.normal(size=5000)
    return [
        case("Positive slope", x5, 2 * x5 + 1, epochs=5000, sample=True),
        case("One step from zero", np.array([1.0, 2.0, 4.0]), np.array([1.0, 3.0, 2.0]), lr=0.1, epochs=1, sample=True),
        case("Three exact steps", r.normal(size=8), r.normal(size=8), lr=0.05, epochs=3),
        case("Negative slope", x5.astype(float), -3 * x5 + 4.0, epochs=4000),
        case("Zero slope", x5.astype(float), np.full(5, 6.0), epochs=4000),
        case("Non-integer inputs", r.uniform(-1, 1, 20), r.uniform(-1, 1, 20), lr=0.1, epochs=300),
        case("Plain Python lists", [0.0, 1.0, 2.0], [1.0, 0.0, 4.0], epochs=200),
        case("Single sample", np.array([2.0]), np.array([5.0]), epochs=50),
        case("5,000 samples", big, 1.5 * big - 0.5 + r.normal(scale=0.2, size=5000), lr=0.1, epochs=400),
        case("Zero epochs", x5.astype(float), x5.astype(float), epochs=0),
        Case("Mismatched lengths", "train_linear_regression", [np.ones(3), np.ones(4)], raises="ValueError"),
        Case("Empty input", "train_linear_regression", [np.ones(0), np.ones(0)], raises="ValueError"),
        Case("Two-dimensional input", "train_linear_regression", [np.ones((3, 1)), np.ones(3)], raises="ValueError"),
    ]
