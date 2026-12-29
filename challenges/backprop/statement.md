Compute the loss and all four gradients of a small regression network, by hand, in NumPy.

$$H = \tanh(XW_1 + b_1) \qquad \hat y = HW_2 + b_2 \qquad L = \frac1n\sum_i(\hat y_i - y_i)^2$$

Write `loss_and_grads(X, y, W1, b1, W2, b2)`.

| Input | Shape |
|---|---|
| `X` | `(n, d)` |
| `y` | `(n,)` |
| `W1` | `(d, h)` |
| `b1` | `(h,)` |
| `W2` | `(h, 1)` |
| `b2` | `(1,)` |

Return `(loss, dW1, db1, dW2, db2)`. Each gradient has the same shape as its parameter.

Look closely at the shape of `y`. Subtracting an `(n,)` array from an `(n, 1)` array does not fail. It quietly gives you an `(n, n)` matrix.

The reference values were checked against both PyTorch autograd and finite differences.
