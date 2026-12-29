import numpy as np


def loss_and_grads(X, y, W1, b1, W2, b2):
    n = len(X)

    Z1 = X @ W1 + b1
    H = np.tanh(Z1)
    pred = H @ W2 + b2
    error = pred - y.reshape(-1, 1)
    loss = np.mean(error ** 2)

    d2 = 2 * error / n
    dW2 = H.T @ d2
    db2 = d2.sum(axis=0)

    d1 = (d2 @ W2.T) * (1 - Z1 ** 2)
    dW1 = X.T @ d1
    db1 = d1.sum(axis=0)

    return loss, dW1, db1, dW2, db2
