The probability had already lost the information the loss needs.

At $z = 40$, the sigmoid is $1 - 4\times10^{-18}$. A 64-bit float cannot hold that, so it becomes exactly 1. `log(1 - p)` is then `log(0)`, which is minus infinity.

The fix never forms the probability:

```python
np.mean(np.maximum(z, 0) - y * z + np.log1p(np.exp(-np.abs(z))))
```

The exponent is at most zero, so `exp` cannot overflow, and `log1p` stays accurate when its argument is tiny. Clipping `p` to `1 - 1e-7` would cap the loss at about 16, which silently hides the worst predictions, exactly the ones you want to see.

This is why PyTorch offers `BCEWithLogitsLoss` and advises against a separate sigmoid.
