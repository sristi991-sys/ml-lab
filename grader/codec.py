"""JSON encoding for the values that cross the sandbox boundary.

Only plain data can be represented: no pickle, no code. A decoded message can be
wrong, but it cannot execute anything, which is why the judge can safely read
what an untrusted worker wrote.
"""
import base64

import numpy as np

MAX_ELEMENTS = 2_000_000
DTYPES = {"float64", "float32", "int64", "int32", "bool"}


def _array(a, kind):
    if a.size > MAX_ELEMENTS:
        raise ValueError(f"returned array is too large ({a.size} elements)")
    if a.dtype.name not in DTYPES:
        a = a.astype("int64" if a.dtype.kind in "iu" else "float64")
    a = np.ascontiguousarray(a) if a.ndim else a
    return {"$": kind, "dtype": a.dtype.name, "shape": list(a.shape),
            "data": base64.b64encode(a.tobytes()).decode("ascii")}


def encode(v, depth=0):
    if depth > 6:
        raise ValueError("returned value is nested too deeply")
    if v is None or isinstance(v, (bool, str, int, float)) and not isinstance(v, np.generic):
        if isinstance(v, str) and len(v) > 10_000:
            raise ValueError("returned string is too long")
        return v
    if isinstance(v, (np.ndarray, np.generic)):
        return _array(np.asarray(v), "nd")
    if type(v).__module__.split(".")[0] == "torch" and hasattr(v, "detach"):
        return _array(v.detach().cpu().numpy(), "t")
    if isinstance(v, (list, tuple)):
        return {"$": type(v).__name__ if type(v) in (list, tuple) else "tuple",
                "items": [encode(x, depth + 1) for x in v]}
    if isinstance(v, dict):
        return {"$": "dict", "items": [[str(k), encode(x, depth + 1)] for k, x in v.items()]}
    raise ValueError(f"cannot return a value of type {type(v).__name__}")


def decode(v, tensors=False):
    """tensors=True rebuilds torch tensors; otherwise everything becomes NumPy."""
    if not isinstance(v, dict):
        return v
    kind = v.get("$")
    if kind in ("nd", "t"):
        if v["dtype"] not in DTYPES:
            raise ValueError("unexpected dtype")
        a = np.frombuffer(base64.b64decode(v["data"]), dtype=v["dtype"]).reshape(v["shape"]).copy()
        if kind == "t" and tensors:
            import torch
            return torch.from_numpy(a)
        return a
    if kind == "list":
        return [decode(x, tensors) for x in v["items"]]
    if kind == "tuple":
        return tuple(decode(x, tensors) for x in v["items"])
    if kind == "dict":
        return {k: decode(x, tensors) for k, x in v["items"]}
    raise ValueError("unknown value kind")


class Tensor:
    """Marks a NumPy array the worker should receive as a torch tensor."""

    def __init__(self, a):
        self.a = np.asarray(a)


def encode_arg(v):
    if isinstance(v, Tensor):
        return _array(v.a, "t")
    return encode(v)
