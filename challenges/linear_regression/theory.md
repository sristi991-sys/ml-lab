## The model

A line has two parameters. The weight $w$ sets the slope and the bias $b$ sets the height at $x = 0$.

$$\hat y_i = w x_i + b$$

## The loss

Mean squared error scores a pair $(w, b)$ by how far its predictions miss.

$$L(w, b) = \frac{1}{n}\sum_{i=1}^{n}(\hat y_i - y_i)^2$$

Squaring makes every miss count as positive and makes large misses count much more than small ones. For a line, $L$ is a bowl with exactly one lowest point, so gradient descent cannot get stuck in the wrong valley.

## The gradients

Write the error as $e_i = \hat y_i - y_i$. By the chain rule, $\partial e_i^2 / \partial w = 2 e_i \cdot \partial \hat y_i / \partial w$, and $\partial \hat y_i / \partial w = x_i$. The bias has derivative 1.

$$\frac{\partial L}{\partial w} = \frac{2}{n}\sum_i e_i x_i \qquad \frac{\partial L}{\partial b} = \frac{2}{n}\sum_i e_i$$

## The update

The gradient points uphill, so step the other way.

$$w \leftarrow w - \eta\,\frac{\partial L}{\partial w} \qquad b \leftarrow b - \eta\,\frac{\partial L}{\partial b}$$

The learning rate $\eta$ controls the step size. If it is too small, training crawls. If it is too large, each step overshoots the bottom of the bowl and the loss grows. The largest stable value depends on the data: it shrinks as the values of $x$ get bigger, which is why inputs are usually standardized first.

## Where people slip

- **Updating `w`, then recomputing predictions for `b`.** Both gradients must come from the same point.
- **Using a sum where the loss has a mean.** The effective learning rate then grows with the dataset.
- **Integer arrays.** In-place updates on an integer array raise or truncate. Convert to float first.
