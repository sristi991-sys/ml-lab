Unit tests for this function pass. In the real model, which processes batches, the network barely learns.

**What you see**

```text
one sequence   (4, 8)      weights.sum(-1) = [1.00, 1.00, 1.00, 1.00]
a batch        (2, 4, 8)   weights.sum(-1) = [[1.24, 0.82, 0.81, 1.14], ...]
```

**What should happen**

Each query's weights should sum to 1 over the keys, for any number of batch dimensions.

No error is raised, because every shape is still valid. Change one argument.
