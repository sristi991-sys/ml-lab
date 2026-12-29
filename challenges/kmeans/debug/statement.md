This implementation passes on well-separated blobs. On other data, the output suddenly fills with `nan` and every point lands in cluster 0.

**What you see**

```text
RuntimeWarning: Mean of empty slice.
centers = [[nan nan], [3.33 3.33], [nan nan]]
```

**What should happen**

When cluster `i` has no points, its center should fall back to `X[i % len(X)]`, and training should carry on normally.

Fix the code without changing the behaviour of clusters that do have points.
