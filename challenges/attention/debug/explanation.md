The softmax axis was counted from the front.

```python
torch.softmax(scores, dim=1)    # keys for (n, m), queries for (batch, n, m)
torch.softmax(scores, dim=-1)   # always keys
```

For one sequence, scores have shape `(n, m)`, and `dim=1` is the key axis. A batch adds a dimension in front, everything shifts by one, and `dim=1` now normalizes over the queries.

Nothing crashes, because softmax keeps the shape. The only visible symptom is that rows stop summing to 1. When code must accept extra leading dimensions, count axes from the end, and always test with a batch larger than one.
