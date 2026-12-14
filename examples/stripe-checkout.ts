// examples/stripe-checkout.ts (server only: it uses your own Stripe secret key)
// Creates a Stripe Checkout Session for a credit pack or a plan. Only the fields that matter for credits
// are set here; add your own (the customer, tax, a cancel address and so on).

export interface CreditsCheckout {
  /** Your own id for the signed-in user. */
  userId: string;
  /** A Stripe price that has `credits` in its metadata. */
  priceId: string;
  /** "payment" for a pack, "subscription" for a plan. */
  mode: 'payment' | 'subscription';
  quantity?: number;
  successUrl: string;
}

/** The form fields for POST https://api.stripe.com/v1/checkout/sessions. */
export function checkoutSessionParams(input: CreditsCheckout): URLSearchParams {
  const fields = new URLSearchParams();
  fields.set('mode', input.mode);
  fields.set('line_items[0][price]', input.priceId);
  fields.set('line_items[0][quantity]', String(input.quantity ?? 1));
  fields.set('success_url', input.successUrl);
  // This is what ties the payment to your user: without it the credits have nowhere to go.
  fields.set('client_reference_id', input.userId);
  // For a plan, put the id on the subscription too: Stripe copies it onto every invoice of the subscription.
  if (input.mode === 'subscription') fields.set('subscription_data[metadata][user_id]', input.userId);
  return fields;
}

/** Creates the session and returns it as Stripe answered. `fetchFn` is only there so that a test can stand in for Stripe. */
export async function createCheckoutSession(stripeSecretKey: string, input: CreditsCheckout, fetchFn: typeof fetch = fetch): Promise<Record<string, unknown>> {
  const res = await fetchFn('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: { authorization: `Bearer ${stripeSecretKey}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: checkoutSessionParams(input).toString(),
  });
  if (!res.ok) throw new Error(`Stripe answered ${res.status}`);
  return (await res.json()) as Record<string, unknown>;
}
