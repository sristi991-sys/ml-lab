Training logs look healthy, then the loss jumps to `inf`, usually after the model has become good.

**What you see**

```text
bce_with_logits(z=[40.0], y=[0.0])   ->  inf
RuntimeWarning: divide by zero encountered in log
```

**What should happen**

The true loss at $z = 40$, $y = 0$ is $\log(1 + e^{40}) \approx 40$. It must be finite and accurate for any finite score.

`sigmoid` and the training loop are correct. Fix the loss. Clipping the probabilities will not pass, because it returns the wrong number.
