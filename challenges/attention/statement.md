Implement scaled dot-product attention with PyTorch tensors.

$$\text{Attention}(Q, K, V) = \text{softmax}\left(\frac{QK^\top}{\sqrt{d_k}}\right)V$$

Write `attention(Q, K, V, mask=None)`.

- `Q` has shape `(..., n, d_k)`, `K` has shape `(..., m, d_k)` and `V` has shape `(..., m, d_v)`. There may be no batch dimension, one, or several.
- `mask`, if given, is a boolean tensor that broadcasts to `(..., n, m)`. `True` means the query may look at that key. Every query can see at least one key.
- Return `(output, weights)` with shapes `(..., n, d_v)` and `(..., n, m)`.

**Example**

```python
Q = K = V = torch.eye(2)
output, weights = attention(Q, K, V)
# each row of weights sums to 1
```

The built-in `scaled_dot_product_attention` is switched off. `torch.softmax` is fine.
