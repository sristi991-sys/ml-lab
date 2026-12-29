The derivative of tanh was written in terms of the wrong variable.

```python
d1 = (d2 @ W2.T) * (1 - Z1 ** 2)   # wrong
d1 = (d2 @ W2.T) * (1 - H ** 2)    # right, because H = tanh(Z1)
```

The rule is $\tanh'(z) = 1 - \tanh^2(z)$. The square applies to the *output* of tanh. Near zero, $\tanh(z) \approx z$, so the two agree and the bug hides. Once $|z| > 1$ the wrong version turns negative and pushes weights the wrong way, which explains the sudden spikes.

The table narrows it down. Gradients for `W2` and `b2` are right, so the forward pass, the loss and `d2` are right. Only the step from `d2` to `d1` can be at fault.
