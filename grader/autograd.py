"""PyTorch autograd for the backprop visualizer. Fixed code, numeric input only."""
import json
import sys

import torch

d = json.loads(sys.stdin.read())
leaf = lambda v: torch.tensor(v, dtype=torch.float64, requires_grad=True)
W1, b1, W2, b2 = leaf(d["W1"]), leaf(d["b1"]), leaf(d["W2"]), leaf(d["b2"])
x = torch.tensor([d["x"]], dtype=torch.float64)
out = torch.tanh(x @ W1 + b1) @ W2 + b2
loss = ((out.squeeze(-1) - d["y"]) ** 2).mean()
loss.backward()
print(json.dumps({"loss": loss.item(), "dW1": W1.grad.tolist(), "db1": b1.grad.tolist(),
                  "dW2": W2.grad.tolist(), "db2": b2.grad.tolist(), "version": torch.__version__}))
