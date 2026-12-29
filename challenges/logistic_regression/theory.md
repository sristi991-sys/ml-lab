## From score to probability

A linear score $z = w^\top x + b$ can be any real number. The sigmoid squeezes it into $(0, 1)$.

$$\sigma(z) = \frac{1}{1 + e^{-z}}$$

## The loss

Cross-entropy is the negative log-likelihood of the labels.

$$L = -\frac{1}{n}\sum_i \big[ y_i \log \sigma(z_i) + (1 - y_i)\log(1 - \sigma(z_i)) \big]$$

## Why the obvious code breaks

In floating point, $\sigma(40)$ rounds to exactly 1. Then $\log(1 - 1)$ is $-\infty$, even though the true loss is about 40. Clipping the probability hides the crash but returns the wrong number.

Work from the score instead. Substituting $\sigma$ and simplifying gives

$$\ell(z, y) = \log(1 + e^{z}) - yz$$

and pulling out the large term keeps the exponent at or below zero:

$$\ell(z, y) = \max(z, 0) - yz + \log\left(1 + e^{-|z|}\right)$$

The sigmoid has the same problem and the same cure. For negative $z$, use the equivalent form $e^{z} / (1 + e^{z})$.

## The gradient

The derivative of the sigmoid is $\sigma(1 - \sigma)$, and it cancels against the derivative of the log. What is left is very short:

$$\frac{\partial L}{\partial w} = \frac{1}{n} X^\top(\sigma(z) - y) \qquad \frac{\partial L}{\partial b} = \frac{1}{n}\sum_i(\sigma(z_i) - y_i)$$

It has the same shape as linear regression: error times input.

## Where people slip

- **`np.where` evaluates both branches.** The branch you discard can still overflow and warn. Bound its input first.
- **A leftover factor of 2** copied from mean squared error.
- **Separable data.** The weights grow forever because a larger weight always lowers the loss a little. Regularization fixes this.
