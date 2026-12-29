`update_centers` averaged each cluster without checking that it had any points.

```python
X[labels == i].mean(axis=0) if np.any(labels == i) else X[i % len(X)]
```

The mean of an empty selection is `0 / 0`, which is `NaN`. It spreads on the next step: every distance to that center is `NaN`, and `argmin` returns the position of the first `NaN` it meets. That is why all points collapse into a single cluster.

A cluster empties when its center starts far from the data, or when two centers start at the same place and the tie always goes to the first. Reseeding the empty cluster at a data point keeps `k` clusters alive.
