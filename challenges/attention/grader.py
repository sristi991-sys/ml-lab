import numpy as np

from grader.cases import Case
from grader.codec import Tensor


def softmax(s, axis):
    s = s - s.max(axis=axis, keepdims=True)
    e = np.exp(s)
    return e / e.sum(axis=axis, keepdims=True)


def ref(Q, K, V, mask=None, *, scale=None, axis=-1, mask_after=False, ignore_mask=False, invert=False):
    s = Q @ np.swapaxes(K, -1, -2) / (np.sqrt(Q.shape[-1]) if scale is None else scale)
    if mask is not None and not ignore_mask and not mask_after:
        s = np.where(~mask if invert else mask, s, -np.inf)
    with np.errstate(all="ignore"):
        w = softmax(s, axis)
    if mask_after:
        w = np.where(mask, w, 0)
    return w @ V, w


def case(name, Q, K, V, mask=None, **kw):
    d = Q.shape[-1]
    Q, K, V = (a.astype(np.float32) for a in (Q, K, V))
    big = [a.astype(np.float64) for a in (Q, K, V)]
    wrong = []
    if mask is not None:
        wrong += [
            (ref(*big, mask, ignore_mask=True), "The mask had no effect."),
            (ref(*big, mask, mask_after=True), "The mask was applied after the softmax, so rows no longer sum to 1. Set blocked scores to -inf first."),
            (ref(*big, mask, invert=True), "The mask is inverted. True means the position may be attended to."),
        ]
    wrong += [
        (ref(*big, mask, scale=1), "The scores were not scaled. Divide by sqrt(d_k)."),
        (ref(*big, mask, scale=d), "The scores were divided by d_k. Divide by its square root."),
    ]
    for ax in range(-Q.ndim, -1):
        wrong.append((ref(*big, mask, axis=ax), "The softmax ran over the wrong dimension. Each query's weights must sum to 1 over the keys, so use dim=-1."))
    wrong.append(("nonfinite", "exp overflowed. torch.softmax handles large scores safely."))
    return Case(name, "attention", [Tensor(Q), Tensor(K), Tensor(V)], ref(*big, mask),
                {} if mask is None else {"mask": Tensor(mask)}, outputs=("output", "weights"),
                rtol=1e-4, atol=2e-5, mistakes=wrong, **kw)


def cases():
    r = np.random.default_rng(5)
    n = lambda *s: r.normal(size=s)
    causal = np.tril(np.ones((5, 5), bool))
    pad = np.ones((3, 1, 6), bool)
    pad[0, 0, 4:] = pad[1, 0, 2:] = False
    return [
        case("One sequence", n(3, 4), n(3, 4), n(3, 2), sample=True),
        case("Causal mask", n(5, 8), n(5, 8), n(5, 8), causal, sample=True),
        case("Batch of sequences", n(2, 4, 8), n(2, 4, 8), n(2, 4, 8)),
        case("Batch size equals length", n(4, 4, 8), n(4, 4, 8), n(4, 4, 8)),
        case("Cross-attention, different lengths", n(2, 3, 8), n(2, 7, 8), n(2, 7, 5)),
        case("Two batch dimensions (heads)", n(2, 4, 5, 6), n(2, 4, 5, 6), n(2, 4, 5, 6)),
        case("Large inputs", n(2, 4, 8) * 60, n(2, 4, 8) * 60, n(2, 4, 8)),
        case("Wide keys, d_k = 256", n(2, 6, 256), n(2, 6, 256), n(2, 6, 16)),
        case("Causal mask on a batch", n(3, 5, 8), n(3, 5, 8), n(3, 5, 8), causal),
        case("Padding mask that broadcasts", n(3, 4, 8), n(3, 6, 8), n(3, 6, 8), pad),
    ]
