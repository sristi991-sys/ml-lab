## Backpropagation is bookkeeping

A network is a chain of simple functions. The chain rule says the derivative of a chain is the product of the derivatives of its links. Backpropagation evaluates that product from the loss backwards, reusing each intermediate result, so every gradient together costs about as much as one more forward pass.

## Forward

Keep the intermediate values. The backward pass needs them.

$$Z_1 = XW_1 + b_1 \qquad H = \tanh(Z_1) \qquad \hat y = HW_2 + b_2$$

## Backward

Start where the loss is. For mean squared error,

$$\delta_2 = \frac{\partial L}{\partial \hat y} = \frac{2}{n}(\hat y - y)$$

The output layer is linear, so its gradients are the incoming error times its input.

$$\frac{\partial L}{\partial W_2} = H^\top\delta_2 \qquad \frac{\partial L}{\partial b_2} = \sum_i \delta_{2,i}$$

Send the error through $W_2$, then through the activation. The derivative of $\tanh(z)$ is $1 - \tanh^2(z)$, and $\tanh(z)$ is the $H$ you already have.

$$\delta_1 = (\delta_2 W_2^\top) \odot (1 - H^2)$$

The first layer has the same form as the last.

$$\frac{\partial L}{\partial W_1} = X^\top\delta_1 \qquad \frac{\partial L}{\partial b_1} = \sum_i \delta_{1,i}$$

## Let the shapes guide you

A gradient always has the shape of its parameter. $W_1$ is $(d, h)$, $X^\top$ is $(d, n)$ and $\delta_1$ is $(n, h)$, so there is only one way to multiply them.

## Check your work

Nudge one parameter by a small $\varepsilon$ and compare.

$$\frac{\partial L}{\partial \theta} \approx \frac{L(\theta + \varepsilon) - L(\theta - \varepsilon)}{2\varepsilon}$$

With $\varepsilon = 10^{-5}$ the two should agree to about seven digits. This is slow and completely reliable, so use it whenever you write a backward pass.
