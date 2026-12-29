Implement K-means (Lloyd's algorithm) as three functions.

**`assign_clusters(X, centers)`** returns the index of the nearest center for every row of `X`, using Euclidean distance. On a tie, choose the lowest index.

**`update_centers(X, labels, k)`** returns a `(k, d)` array where row `i` is the mean of the points labelled `i`. If cluster `i` has no points, use `X[i % len(X)]`.

**`kmeans(X, centers, max_iters=100, tol=1e-6)`** repeats these two steps:

1. Assign points to the current centers.
2. Compute the new centers. If no center moved by more than `tol`, stop.

It returns `(centers, labels)`, where `labels` are the assignments to the centers you return.

**Example**

```python
X = np.array([[0., 0.], [0., 1.], [9., 9.], [9., 8.]])
kmeans(X, np.array([[0., 0.], [1., 1.]]))
# centers [[0, 0.5], [9, 8.5]], labels [0, 0, 1, 1]
```

One hidden test has 60,000 points and 60 centers. Comparing pairs one at a time in Python will not finish within the 3 second limit. Do not modify the arrays you are given.
