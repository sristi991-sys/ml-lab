import numpy as np

from grader.cases import Case


def dist(X, C, order=2):
    d = X[:, None] - C[None]
    return np.abs(d).sum(2) if order == 1 else (d ** 2).sum(2)


def assign(X, C):
    return dist(X, C).argmin(1)


def update(X, labels, k):
    return np.stack([X[labels == i].mean(0) if (labels == i).any() else X[i % len(X)] for i in range(k)])


def lloyd(X, C, iters=100, tol=1e-6):
    stale = None
    for _ in range(iters):
        stale = assign(X, C)
        new = update(X, stale, len(C))
        moved = np.linalg.norm(new - C, axis=1).max()
        C = new
        if moved <= tol:
            break
    return C, assign(X, C), stale


def a_case(name, X, C, **kw):
    return Case(name, "assign_clusters", [X, C], assign(X, C), outputs=("labels",), mistakes=[
        (dist(X, C).argmax(1), "These are the farthest centers, not the nearest. Use argmin."),
        (dist(X, C, 1).argmin(1), "These labels match Manhattan distance. The task asks for Euclidean distance."),
    ], **kw)


def u_case(name, X, labels, k, **kw):
    wrong = [("nonfinite", "A cluster with no points has no mean. Fall back to X[i % len(X)].")]
    counts = np.bincount(labels, minlength=k)
    if (counts == 0).any():
        z = update(X, labels, k)
        z[counts == 0] = 0
        wrong.append((z, "Empty clusters became zero vectors. Fall back to X[i % len(X)]."))
        wrong.append((update(X, labels, k)[counts > 0], "Empty clusters were dropped. The result needs k rows."))
    return Case(name, "update_centers", [X, labels, k], update(X, labels, k), outputs=("centers",), mistakes=wrong, **kw)


def k_case(name, X, C, iters=100, **kw):
    c, l, stale = lloyd(X, C, iters)
    wrong = [("nonfinite", "A cluster probably became empty.")]
    if stale is not None and (stale != l).any():
        wrong.append(((c, stale), "The labels are one step behind. Assign once more after the last update."))
    return Case(name, "kmeans", [X, C], (c, l), {"max_iters": iters}, outputs=("centers", "labels"), mistakes=wrong, **kw)


def cases():
    r = np.random.default_rng(3)
    small = np.array([[0.0, 0], [0, 1], [9, 9], [9, 8]])
    blobs = np.concatenate([r.normal(m, 0.6, (60, 2)) for m in ((0, 0), (5, 1), (2, 6))])
    same = np.full((6, 2), 3.0)
    big = r.normal(size=(60000, 2))
    return [
        a_case("Assign: two obvious groups", small, np.array([[0.0, 0], [9, 9]]), sample=True),
        u_case("Update: means", small, np.array([0, 0, 1, 1]), 2, sample=True),
        k_case("Full run on four points", small, np.array([[0.0, 0], [1, 1]]), sample=True),
        a_case("Assign: Euclidean, not Manhattan", np.array([[0.0, 0.0]]), np.array([[3.0, 3.0], [0.0, 5.0]])),
        a_case("Assign: ties pick the lowest index", np.array([[0.0, 0], [2, 0]]), np.array([[1.0, 0], [-1, 0], [3, 0]])),
        a_case("Assign: five dimensions", r.normal(size=(50, 5)), r.normal(size=(4, 5))),
        u_case("Update: empty cluster", small, np.array([0, 0, 0, 0]), 3),
        u_case("Update: empty index past the data", small[:2], np.array([0, 1]), 5),
        k_case("Three blobs", blobs, blobs[[0, 1, 2]]),
        k_case("Stops at max_iters=1", blobs, blobs[[0, 1, 2]], 1),
        k_case("Identical points", same, same[:3].copy()),
        k_case("Center far from all points", small, np.array([[0.0, 0], [500, 500], [9, 9]])),
        a_case("Assign: 60,000 points, 60 centers", big, big[:60]),
    ]
