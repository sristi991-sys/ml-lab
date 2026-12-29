import numpy as np


def assign_clusters(X, centers):
    distances = np.linalg.norm(X[:, None] - centers[None, :], axis=2)
    return np.argmin(distances, axis=1)


def update_centers(X, labels, k):
    return np.array([
        X[labels == i].mean(axis=0) if np.any(labels == i) else X[i % len(X)]
        for i in range(k)
    ])


def kmeans(X, centers, max_iters=100, tol=1e-6):
    X = np.asarray(X, dtype=float)
    centers = np.array(centers, dtype=float)
    for _ in range(max_iters):
        labels = assign_clusters(X, centers)
        new_centers = update_centers(X, labels, len(centers))
        moved = np.linalg.norm(new_centers - centers, axis=1).max()
        centers = new_centers
        if moved <= tol:
            break
    return centers, assign_clusters(X, centers)
