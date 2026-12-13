/**
 * What the pricing section sells. The texts here are only labels: how many credits a price really
 * grants is set in UserCredits (or on the price in Paddle), so keep the two in step.
 *
 * Everything in this file is public by nature (it ends up in the browser), hence NEXT_PUBLIC_.
 */
export interface Plan {
  id: string;
  name: string;
  price: string;
  credits: string;
  note: string;
  /** Paddle price id (pri_...). Empty until you set the env var. */
  priceId: string;
}

export const plans: Plan[] = [
  {
    id: 'monthly',
    name: 'Monthly plan',
    price: '$19 / month',
    credits: '1,000 credits every month',
    note: 'Credits left over at the end of a month expire.',
    priceId: process.env.NEXT_PUBLIC_PADDLE_PRICE_MONTHLY ?? '',
  },
  {
    id: 'pack-small',
    name: 'Small pack',
    price: '$5 once',
    credits: '200 credits',
    note: 'Never expire.',
    priceId: process.env.NEXT_PUBLIC_PADDLE_PRICE_PACK_SMALL ?? '',
  },
  {
    id: 'pack-large',
    name: 'Large pack',
    price: '$20 once',
    credits: '1,000 credits',
    note: 'Never expire.',
    priceId: process.env.NEXT_PUBLIC_PADDLE_PRICE_PACK_LARGE ?? '',
  },
];

export const paddle = {
  /** Paddle's client-side token (test_... in sandbox). It is meant to be public. */
  clientToken: process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN ?? '',
  /** "sandbox" unless you explicitly switch to "production". */
  environment: process.env.NEXT_PUBLIC_PADDLE_ENVIRONMENT === 'production' ? ('production' as const) : ('sandbox' as const),
};
