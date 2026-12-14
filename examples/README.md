# UserCredits examples

UserCredits is a hosted prepaid credits ledger for AI apps that sell through Paddle or Stripe.

Seven short files, one per task. Every file on this page is run by [`tests/examples.test.ts`](../tests/examples.test.ts)
(`npm test`), and that test also checks that the code shown here is the file word for word.

| Task | File |
| --- | --- |
| [Install the SDK and read a balance](#install-the-sdk-and-read-a-balance) | `install.ts` |
| [Connect Paddle](#connect-paddle) | `paddle-checkout.ts` |
| [Connect Stripe](#connect-stripe) | `stripe-checkout.ts` |
| [Charge for an AI call with withCredits](#charge-for-an-ai-call-with-withcredits) | `with-credits.ts` |
| [Failed generations: a slow job that may fail](#failed-generations-a-slow-job-that-may-fail) | `failed-generation.ts` |
| [Concurrent spends: two requests at the same moment](#concurrent-spends-two-requests-at-the-same-moment) | `concurrent-spends.ts` |
| [Refunds: when the credits were already spent](#refunds-when-the-credits-were-already-spent) | `after-refund.ts` |

Rules that hold in every example:

- The API key is a secret and stays on your server. A sandbox key starts with `ck_test_`, a live key with `ck_live_`.
- Your app never adds credits after a checkout. UserCredits grants them when Paddle or Stripe reports the payment.
- The user id is your own id for the signed-in user. It must travel with the checkout, or the credits have nowhere to go.
- Amounts are whole numbers of credits.

## Install the SDK and read a balance

```bash
npm install @usercredits/sdk
```

The sandbox is free: sign up at https://usercredits.dev and you get a sandbox key at once.

```ts
// npm install @usercredits/sdk
import { Credits } from '@usercredits/sdk';

/**
 * One client for the whole server. The key is a secret (ck_test_... in the sandbox, ck_live_... in live):
 * keep it in an environment variable and never send it to the browser. The SDK refuses to run in one.
 */
export function createCredits(): Credits {
  const apiKey = process.env.USERCREDITS_API_KEY;
  if (!apiKey) throw new Error('Set USERCREDITS_API_KEY (a sandbox key starts with ck_test_)');
  // USERCREDITS_BASE_URL is only for the local stand-in. Without it the SDK talks to https://api.usercredits.dev.
  return new Credits({ apiKey, ...(process.env.USERCREDITS_BASE_URL ? { baseUrl: process.env.USERCREDITS_BASE_URL } : {}) });
}

/** What a user can spend now, and what is set aside for calls that are still running. A new user has 0. */
export async function balanceOf(credits: Credits, userId: string): Promise<{ available: number; held: number }> {
  const { available, held } = await credits.getBalance(userId);
  return { available, held };
}
```

## Connect Paddle

In the UserCredits dashboard, paste one Paddle API key. The webhook is created for you. Then two pieces of
data tie a payment to credits: the number of credits on the price, and your user id in the checkout.

```ts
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
```

More: https://usercredits.dev/paddle/

## Connect Stripe

In the UserCredits dashboard, paste a restricted Stripe key. On each Stripe price, set `credits` in its
metadata. In the checkout, pass your user id as the client reference id.

```ts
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
```

More: https://usercredits.dev/stripe/

## Charge for an AI call with withCredits

One call holds the credits, runs the work and charges. If the work throws, the credits go back. If the user
cannot pay, the work never starts.

```ts
import { Credits, InsufficientCreditsError } from '@usercredits/sdk';

const COST = 10; // credits one image costs

/**
 * The whole paid action in one call: hold the credits, run the work, charge when it succeeds.
 * If generate() throws, the hold is released and the error is passed on. If the user cannot pay,
 * generate() never runs.
 */
export async function generateImage(
  credits: Credits,
  userId: string,
  prompt: string,
  generate: (prompt: string) => Promise<string>,
): Promise<{ ok: true; image: string } | { ok: false; status: 402; available: number }> {
  try {
    const image = await credits.withCredits(userId, COST, () => generate(prompt));
    return { ok: true, image };
  } catch (err) {
    // Answer with 402 and show a "buy credits" button.
    if (err instanceof InsufficientCreditsError) return { ok: false, status: 402, available: err.available };
    throw err;
  }
}
```

## Failed generations: a slow job that may fail

For work that finishes later (a video, a queue job): hold the credits when the job starts, and charge or
release when it reports back. A job that never reports back costs nothing: the hold runs out by itself.

```ts
import { Credits, InsufficientCreditsError } from '@usercredits/sdk';

const COST = 25; // credits per video
const JOB_TIMEOUT_SECONDS = 30 * 60; // a job that has not reported back by then is treated as failed

/**
 * Step 1, when the user asks for a video: hold the credits, then queue the job.
 * The idempotency key is your own job id, so a retried request cannot hold the credits twice.
 */
export async function startJob(
  credits: Credits,
  userId: string,
  jobId: string,
): Promise<{ ok: true; reservationId: string } | { ok: false; reason: 'not_enough_credits'; available: number }> {
  try {
    const held = await credits.reserve({ userId, amount: COST, ttlSeconds: JOB_TIMEOUT_SECONDS, idempotencyKey: `job-${jobId}`, metadata: { jobId } });
    return { ok: true, reservationId: held.reservation.id };
  } catch (err) {
    if (err instanceof InsufficientCreditsError) return { ok: false, reason: 'not_enough_credits', available: err.available };
    throw err;
  }
}

/**
 * Step 2, when the job reports back (a webhook from the model provider, a queue worker, a poll):
 * charge if it worked, give every credit back if it did not. Both are safe to repeat.
 *
 * If the job never reports back, do nothing: the hold runs out after JOB_TIMEOUT_SECONDS
 * and the credits return to the user on their own.
 */
export async function finishJob(credits: Credits, reservationId: string, outcome: 'succeeded' | 'failed'): Promise<{ charged: number }> {
  if (outcome === 'failed') {
    await credits.release(reservationId);
    return { charged: 0 };
  }
  const done = await credits.confirm(reservationId);
  return { charged: done.reservation.confirmedAmount ?? 0 };
}

/**
 * Later, for a job that was charged and then turned out to be bad (a corrupt file, a support complaint):
 * a confirmed charge is final, so the credits are given back as a new grant.
 * The key is tied to the job, so the same job is paid back once however often this runs.
 */
export async function giveBack(credits: Credits, userId: string, jobId: string, amount: number): Promise<{ available: number }> {
  const { balance } = await credits.grant({
    userId,
    amount,
    reason: `Job ${jobId} failed after it was charged`,
    idempotencyKey: `give-back-${jobId}`,
  });
  return { available: balance.available };
}
```

## Concurrent spends: two requests at the same moment

A user has 500 credits and sends two requests that cost 400 each, at the same moment. Exactly one runs.
The other is refused before any work starts.

```ts
import { Credits, InsufficientCreditsError } from '@usercredits/sdk';

const COST = 400; // credits one generation costs

/**
 * One generation. withCredits holds the credits first, runs the work, then charges; if the work throws,
 * the hold is released. When the user cannot cover the hold, the work never starts.
 */
export async function generate(
  credits: Credits,
  userId: string,
  callModel: () => Promise<string>,
): Promise<{ ok: true; text: string } | { ok: false; reason: 'not_enough_credits'; available: number }> {
  try {
    return { ok: true, text: await credits.withCredits(userId, COST, callModel) };
  } catch (err) {
    if (err instanceof InsufficientCreditsError) return { ok: false, reason: 'not_enough_credits', available: err.available };
    throw err;
  }
}

/**
 * Two generations for the same user at the same moment, for example a double click or two browser tabs.
 * With 500 credits and a cost of 400, exactly one runs. Which one is not decided in advance.
 */
export async function twoAtOnce(credits: Credits, userId: string, callModel: () => Promise<string>) {
  return Promise.all([generate(credits, userId, callModel), generate(credits, userId, callModel)]);
}
```

The same case, step by step with the numbers: https://usercredits.dev/simulator/double-spending/

## Refunds: when the credits were already spent

When Paddle or Stripe reports a refund or a chargeback, UserCredits takes the credits back by itself. If
they were already spent, the user's balance goes below zero: they owe credits, and their next purchase pays
that off first. Your app only has to read the balance.

```ts
import type { Credits } from '@usercredits/sdk';

/**
 * A refund can arrive after the credits were spent. The balance then goes below zero:
 * the user owes credits, and the next purchase pays them off first.
 */
export async function creditStatus(credits: Credits, userId: string): Promise<{ canGenerate: boolean; available: number; owes: number }> {
  const { available } = await credits.getBalance(userId);
  return { canGenerate: available > 0, available: Math.max(0, available), owes: Math.max(0, -available) };
}

/** Every time credits were taken back from this user because of a refund or chargeback, newest first. */
export async function refundsApplied(credits: Credits, userId: string): Promise<Array<{ at: string; creditsTakenBack: number; reason: unknown }>> {
  const { entries } = await credits.listEntries(userId, { limit: 200 });
  return entries
    .filter((e) => e.type === 'clawback')
    .map((e) => ({ at: e.createdAt, creditsTakenBack: -e.availableDelta, reason: e.metadata.reason ?? null }));
}
```

The same case, step by step with the numbers: https://usercredits.dev/simulator/refund-after-spending/

---

UserCredits · usercredits.dev · @usercredits/sdk
