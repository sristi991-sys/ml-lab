Fit the line $\hat y = wx + b$ to one-dimensional data with **batch gradient descent**.

Write `train_linear_regression(X, y, lr=0.01, epochs=1000)`.

- `X` and `y` are one-dimensional, equal in length. They may arrive as lists or as integer arrays.
- Start from $w = 0$ and $b = 0$.
- On every epoch, compute both gradients from the **same** predictions, then update both parameters once.
- Minimize mean squared error, averaged over all samples.
- Return `(w, b)`.
- Raise `ValueError` if the input is empty, is not one-dimensional, or the lengths differ.

**Example**

```python
w, b = train_linear_regression([1, 2, 3, 4, 5], [3, 5, 7, 9, 11], epochs=5000)
# w ≈ 2, b ≈ 1
```

Closed-form solvers such as `np.polyfit` and `np.linalg.lstsq` are switched off. The tests compare your parameters after one step as well as after thousands, so a loop that merely ends up near the answer is not enough.
