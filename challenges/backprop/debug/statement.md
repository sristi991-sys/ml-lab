This network trains, but it learns slowly and its loss sometimes shoots up. A finite-difference check disagrees with some of the gradients.

**What you see**

```text
param   max relative difference
W1      1.0e+00
b1      9.8e-01
W2      2.3e-11
b2      3.9e-11
```

**What should happen**

All four gradients should agree with finite differences to at least six digits.

Read that table before you read the code. It already tells you which half of the backward pass is fine. Change one expression.
