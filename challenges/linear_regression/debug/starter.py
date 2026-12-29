import numpy as np


def train_linear_regression(X, y, lr=0.01, epochs=1000):
    X = np.asarray(X, dtype=float)
    y = np.asarray(y, dtype=float)
    if X.ndim != 1 or X.shape != y.shape or len(X) == 0:
        raise ValueError("X and y must be non-empty 1-D arrays of equal length")

    w, b = 0.0, 0.0
    n = len(X)
    for _ in range(epochs):
        error = w * X + b - y
        dw = (2 / n) * np.sum(error * X)
        db = (2 / n) * np.sum(error)
        w = w + lr * dw
        b = b + lr * db
    return w, b
