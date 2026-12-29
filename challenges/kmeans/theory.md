## The goal

K-means splits $n$ points into $k$ groups so that points sit close to the center of their own group. It minimizes the within-cluster sum of squares, often called inertia.

$$J = \sum_{i=1}^{n} \lVert x_i - \mu_{c_i} \rVert^2$$

Here $c_i$ is the cluster of point $i$ and $\mu_j$ is the center of cluster $j$.

## Two alternating steps

Finding the best $c$ and $\mu$ together is hard. Fixing one makes the other easy.

**Assign.** With the centers fixed, each point's best choice is its nearest center.

$$c_i = \arg\min_j \lVert x_i - \mu_j \rVert^2$$

**Update.** With the assignments fixed, setting $\partial J / \partial \mu_j = 0$ gives

$$\mu_j = \frac{1}{|C_j|}\sum_{i \in C_j} x_i$$

which is the mean, and the reason for the algorithm's name.

## Why it stops

Neither step can increase $J$, and there are finitely many ways to assign points. So the algorithm always converges. It converges to a *local* minimum, though, and a poor start can give a poor answer. In practice you run it several times or start with k-means++.

## Vectorizing the distances

Give the arrays shapes that broadcast: `X[:, None]` is $(n, 1, d)$ and `centers[None]` is $(1, k, d)$. Their difference is $(n, k, d)$, and a norm over the last axis leaves an $(n, k)$ table of distances. One `argmin` along axis 1 finishes the job.

## Where people slip

- **Empty clusters.** The mean of nothing is `NaN`, and one `NaN` center then corrupts every later comparison.
- **Stale labels.** Centers move after the last assignment, so labels from before the move may not match the centers you return.
- **Scale.** A feature measured in thousands drowns out one measured in fractions. Standardize first.
