Implement binary logistic regression so that it stays correct when the scores are extreme.

**`sigmoid(z)`** returns $1 / (1 + e^{-z})$ elementwise. It must not overflow or emit a warning for any finite input, including $z = \pm 1000$.

**`bce_with_logits(z, y)`** returns the mean binary cross-entropy as one number, computed directly from the raw scores `z` and the labels `y` in {0, 1}. It must stay finite and exact when the model is confidently wrong. For $z = 1000$, $y = 0$ the loss is exactly 1000.

**`train_logistic_regression(X, y, lr=0.1, epochs=1000)`** runs batch gradient descent from zero weights and zero bias on the mean loss. `X` has shape `(n, d)` and `y` has shape `(n,)`. Return `(w, b)`, where `w` has shape `(d,)` and `b` is a number.

**Example**

```python
sigmoid(np.array([-1000., 0., 1000.]))   # [0., 0.5, 1.]
bce_with_logits(np.array([0.]), np.array([1.]))   # 0.693147
```
