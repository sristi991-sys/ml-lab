The loop added the gradient instead of subtracting it.

```python
w = w + lr * dw   # climbs the loss surface
w = w - lr * dw   # descends it
```

A gradient points in the direction where the loss increases fastest. Adding it is gradient *ascent*, so every step makes the errors larger, which makes the next gradient larger too. That feedback is why the loss explodes geometrically and doesn't just drift.

A smaller learning rate would only slow the explosion. If the loss rises from the very first step at a tiny learning rate, suspect the sign.
