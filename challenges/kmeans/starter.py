import numpy as np


def assign_clusters(X, centers):
    # TODO: distances from every point to every center, shape (n, k)
    # TODO: index of the nearest center for each point
    pass


def update_centers(X, labels, k):
    # TODO: mean of each cluster, and X[i % len(X)] when cluster i is empty
    pass


def kmeans(X, centers, max_iters=100, tol=1e-6):
    # TODO: alternate the two steps until the centers stop moving
    pass
