import numpy as np

from grader.cases import Case

NAMES = ("loss", "dW1", "db1", "dW2", "db2")


def ref(X, y, W1, b1, W2, b2, *, act="h", scale=None, sign=1, broadcast=False):
    n = len(X)
    Z = X @ W1 + b1
    H = np.tanh(Z)
    e = H @ W2 + b2 - y[:, None]
    loss = (e ** 2).mean()
    if broadcast:  # the (n,1) - (n,) trap
        E = H @ W2 + b2 - y
        loss, e = (E ** 2).mean(), E.sum(1, keepdims=True)
    d2 = sign * (2 / n if scale is None else scale) * e
    slope = {"h": 1 - H ** 2, "z": 1 - Z ** 2, "none": np.ones_like(H), "tanh2": 1 - np.tanh(H) ** 2, "h1": 1 - H}[act]
    d1 = d2 @ W2.T * slope
    return loss, X.T @ d1, d1.sum(0), H.T @ d2, d2.sum(0)


def case(name, n, d, h, seed, scale=1.0, **kw):
    r = np.random.default_rng(seed)
    a = [r.normal(size=(n, d)) * scale, r.normal(size=n), r.normal(size=(d, h)), r.normal(size=h),
         r.normal(size=(h, 1)), r.normal(size=1)]
    right = ref(*a)
    wrong = [
        (ref(*a, act="none"), "The hidden error skipped the activation. Multiply by the derivative of tanh, 1 - H**2."),
        (ref(*a, act="z"), "The tanh derivative uses the input Z. It should be 1 - tanh(Z)**2, which is 1 - H**2."),
        (ref(*a, act="tanh2"), "tanh was applied twice in the derivative. H is already tanh(Z), so use 1 - H**2."),
        (ref(*a, act="h1"), "The derivative of tanh is 1 - H**2, not 1 - H."),
        (ref(*a, scale=2), "The gradients are sums over samples. The loss is a mean, so divide by n."),
        (ref(*a, scale=1 / n), "Every gradient is half its correct size. Differentiating the square gives a factor of 2."),
        (ref(*a, sign=-1), "Every gradient has the wrong sign. The error is prediction minus target."),
    ]
    if n > 1:
        b = ref(*a, broadcast=True)
        wrong.insert(0, (b, "y has shape (n,) and the predictions have shape (n, 1), so the subtraction broadcast to (n, n)."))

    def check(out):
        from grader.cases import judge_output
        plain = Case(name, "", [], right, outputs=NAMES, mistakes=wrong)
        if n > 1 and isinstance(out, (tuple, list)) and len(out) == 5:
            try:
                if np.isclose(float(out[0]), b[0]) and not np.isclose(b[0], right[0]):
                    return wrong[0][1]
            except (TypeError, ValueError):
                pass
        return judge_output(out, plain)
    return Case(name, "loss_and_grads", a, right, check=check, outputs=NAMES,
                error_hint="If shapes clash in the backward pass, check that y did not broadcast: it is (n,), not (n, 1)" if n > 1 else None, **kw)


def cases():
    return [
        case("Two samples, two hidden units", 2, 2, 2, 1, sample=True),
        case("One sample", 1, 3, 2, 2, sample=True),
        case("Batch of 16", 16, 4, 5, 3),
        case("One input feature", 8, 1, 3, 4),
        case("One hidden unit", 8, 3, 1, 5),
        case("Samples equal hidden units", 4, 4, 4, 6),
        case("Saturated activations", 10, 3, 4, 7, scale=20.0),
        case("Batch of 2,000", 2000, 6, 8, 8),
    ]
