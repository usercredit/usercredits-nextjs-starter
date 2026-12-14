// Connecting Paddle takes no code: in the UserCredits dashboard you paste one Paddle API key, and the
// webhook is set up for you. Two things then tie a payment to credits, and both are data, not code.

/**
 * 1. On the price, in Paddle (Catalog > the product > the price > Custom data): how many credits it grants.
 *    A one-time price is a pack. A subscription price grants this amount every billing period.
 */
export const priceCustomData = { credits: 500 };

/**
 * 2. In the checkout, in the browser: your own id for the signed-in user. Without it the credits have
 *    nowhere to go. Pass the result to Paddle.Checkout.open(...).
 */
export function paddleCheckoutOptions(userId: string, priceId: string) {
  return {
    items: [{ priceId, quantity: 1 }],
    customData: { user_id: userId },
  };
}

// There is no webhook handler to write and no "add credits" call after the checkout:
// UserCredits grants the credits when Paddle reports the payment as completed.
