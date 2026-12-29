## A soft lookup

A dictionary returns the value whose key matches exactly. Attention returns a *blend* of all values, weighted by how well each key matches.

- **Query**: what this token is looking for.
- **Key**: what each token offers to be matched on.
- **Value**: what each token hands over when it is matched.

All three are learned linear projections of the token embeddings.

## Dot product

$q \cdot k$ is large when two vectors point the same way. $QK^\top$ computes it for every pair at once, giving one row per query and one column per key.

## Scaling

If the entries of $q$ and $k$ are independent with mean 0 and variance 1, then $q \cdot k = \sum_{i=1}^{d_k} q_i k_i$ has variance $d_k$. In 512 dimensions, typical scores are around $\pm 23$. A softmax over scores that large puts nearly all its weight on one key, and its gradient is close to zero. Dividing by $\sqrt{d_k}$ brings the variance back to 1.

## Softmax

$$\alpha_{ij} = \frac{e^{s_{ij}}}{\sum_{l} e^{s_{il}}}$$

It normalizes across the **keys**, so each query's weights sum to 1. The output is then $\sum_j \alpha_{ij} v_j$.

## Masks

A decoder must not look at later tokens. Set forbidden scores to $-\infty$ *before* the softmax, so that $e^{-\infty} = 0$ and the remaining weights still sum to 1. Zeroing weights *after* the softmax leaves rows that sum to less than 1.

## Where people slip

- **`dim=1` in the softmax.** For one sequence that is the key axis. Add a batch dimension and it becomes the query axis. Use `dim=-1`.
- **`K.T` on a batch.** It reverses every dimension. Use `K.transpose(-2, -1)`.
- **Dividing by $d_k$** instead of its square root, which flattens the weights.
