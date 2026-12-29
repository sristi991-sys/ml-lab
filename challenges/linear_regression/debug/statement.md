A teammate reports that training gets worse the longer it runs. After a few hundred epochs the weight is `nan`.

**What you see**

```text
start           loss 57.0
after 1 epoch   loss 87.1
after 2 epochs  loss 133.3
after 3 epochs  loss 203.8
```

**What should happen**

The loss should fall on every epoch at this learning rate, and `train_linear_regression` should settle near $w = 2$, $b = 1$ for the data $y = 2x + 1$.

The shape checks and the gradient formulas have been reviewed. Fix the training loop. One small change is enough, and lowering the learning rate is not it.
