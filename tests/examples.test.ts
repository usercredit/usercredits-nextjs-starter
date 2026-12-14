/**
 * Runs every file in examples/ and checks that examples/README.md shows those files word for word.
 * Like the other tests, this talks to the local stand-in unless USERCREDITS_BASE_URL and
 * USERCREDITS_API_KEY point at a real sandbox.
 */
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { creditStatus, refundsApplied } from '@/examples/after-refund';
import { twoAtOnce } from '@/examples/concurrent-spends';
import { finishJob, giveBack, startJob } from '@/examples/failed-generation';
import { balanceOf, createCredits } from '@/examples/install';
import { paddleCheckoutOptions, priceCustomData } from '@/examples/paddle-checkout';
import { checkoutSessionParams, createCheckoutSession } from '@/examples/stripe-checkout';
import { generateImage } from '@/examples/with-credits';
import { newUser } from './helpers';
import { STUB_API_KEY } from './stub/usercredits-stub.mjs';

const credits = createCredits();
const onStandIn = process.env.USERCREDITS_API_KEY === STUB_API_KEY;

describe('install: create the client, read a balance', () => {
  it('a new user has nothing; a grant shows up at once', async () => {
    expect(await balanceOf(credits, await newUser())).toEqual({ available: 0, held: 0 });
    expect(await balanceOf(credits, await newUser(30))).toEqual({ available: 30, held: 0 });
  });

  it('says so when the key is missing', () => {
    const key = process.env.USERCREDITS_API_KEY;
    delete process.env.USERCREDITS_API_KEY;
    try {
      expect(() => createCredits()).toThrow(/USERCREDITS_API_KEY/);
    } finally {
      process.env.USERCREDITS_API_KEY = key;
    }
  });
});

describe('connect Paddle and Stripe: the user id travels with the checkout', () => {
  it('Paddle: the price says how many credits, the checkout says for whom', () => {
    expect(priceCustomData).toEqual({ credits: 500 });
    expect(paddleCheckoutOptions('user_42', 'pri_123')).toEqual({ items: [{ priceId: 'pri_123', quantity: 1 }], customData: { user_id: 'user_42' } });
  });

  it('Stripe: the user id is the client reference id, and for a plan it is on the subscription too', async () => {
    const pack = checkoutSessionParams({ userId: 'user_42', priceId: 'price_123', mode: 'payment', successUrl: 'https://example.com/thanks' });
    expect(pack.get('client_reference_id')).toBe('user_42');
    expect(pack.get('line_items[0][price]')).toBe('price_123');
    expect(pack.has('subscription_data[metadata][user_id]')).toBe(false);
    const plan = checkoutSessionParams({ userId: 'user_42', priceId: 'price_456', mode: 'subscription', successUrl: 'https://example.com/thanks' });
    expect(plan.get('subscription_data[metadata][user_id]')).toBe('user_42');

    // Stripe itself is not called: a stand-in records what would have been sent.
    const sent: Array<{ url: string; body: string; auth: string }> = [];
    const fakeStripe = (async (url: RequestInfo | URL, init?: RequestInit) => {
      sent.push({ url: String(url), body: String(init?.body), auth: new Headers(init?.headers).get('authorization') ?? '' });
      return new Response(JSON.stringify({ id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' }), { status: 200 });
    }) as typeof fetch;
    const session = await createCheckoutSession('sk_test_placeholder', { userId: 'user_42', priceId: 'price_123', mode: 'payment', successUrl: 'https://example.com/thanks' }, fakeStripe);
    expect(session.id).toBe('cs_test_1');
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe('https://api.stripe.com/v1/checkout/sessions');
    expect(new URLSearchParams(sent[0].body).get('client_reference_id')).toBe('user_42');
  });
});

describe('withCredits: hold, run, charge', () => {
  it('charges when the work succeeds', async () => {
    const userId = await newUser(25);
    expect(await generateImage(credits, userId, 'a cat', async (prompt) => `image of ${prompt}`)).toEqual({ ok: true, image: 'image of a cat' });
    expect(await balanceOf(credits, userId)).toEqual({ available: 15, held: 0 });
  });

  it('gives the credits back when the work throws, and passes the error on', async () => {
    const userId = await newUser(25);
    await expect(generateImage(credits, userId, 'a cat', async () => Promise.reject(new Error('model is down')))).rejects.toThrow('model is down');
    expect(await balanceOf(credits, userId)).toEqual({ available: 25, held: 0 });
  });

  it('does not start the work when the user cannot pay', async () => {
    const userId = await newUser(5);
    let calls = 0;
    const answer = await generateImage(credits, userId, 'a cat', async () => {
      calls++;
      return 'never';
    });
    expect(answer).toEqual({ ok: false, status: 402, available: 5 });
    expect(calls).toBe(0);
    expect(await balanceOf(credits, userId)).toEqual({ available: 5, held: 0 });
  });
});

describe('failed generations: a slow job that may fail', () => {
  it('a failed job costs nothing, and telling the ledger twice changes nothing', async () => {
    const userId = await newUser(100);
    const job = await startJob(credits, userId, randomUUID());
    if (!job.ok) throw new Error('expected the hold to succeed');
    expect(await balanceOf(credits, userId)).toEqual({ available: 75, held: 25 });
    expect(await finishJob(credits, job.reservationId, 'failed')).toEqual({ charged: 0 });
    expect(await finishJob(credits, job.reservationId, 'failed')).toEqual({ charged: 0 });
    expect(await balanceOf(credits, userId)).toEqual({ available: 100, held: 0 });
  });

  it('a job started twice with the same id holds once; a finished job is charged once', async () => {
    const userId = await newUser(100);
    const jobId = randomUUID();
    const first = await startJob(credits, userId, jobId);
    const again = await startJob(credits, userId, jobId);
    if (!first.ok || !again.ok) throw new Error('expected the hold to succeed');
    expect(again.reservationId).toBe(first.reservationId);
    expect(await balanceOf(credits, userId)).toEqual({ available: 75, held: 25 });
    expect(await finishJob(credits, first.reservationId, 'succeeded')).toEqual({ charged: 25 });
    expect(await finishJob(credits, first.reservationId, 'succeeded')).toEqual({ charged: 25 });
    expect(await balanceOf(credits, userId)).toEqual({ available: 75, held: 0 });
  });

  it('a job that was charged and turned out bad is paid back once, however often that runs', async () => {
    const userId = await newUser(100);
    const jobId = randomUUID();
    const job = await startJob(credits, userId, jobId);
    if (!job.ok) throw new Error('expected the hold to succeed');
    await finishJob(credits, job.reservationId, 'succeeded');
    expect(await giveBack(credits, userId, jobId, 25)).toEqual({ available: 100 });
    expect(await giveBack(credits, userId, jobId, 25)).toEqual({ available: 100 });
  });

  it('a user who cannot pay is told how much they have', async () => {
    expect(await startJob(credits, await newUser(10), randomUUID())).toEqual({ ok: false, reason: 'not_enough_credits', available: 10 });
  });
});

describe('concurrent spends: two requests at the same moment', () => {
  it('with 500 credits and a cost of 400, exactly one runs and the model is called once', async () => {
    const userId = await newUser(500);
    let modelCalls = 0;
    const results = await twoAtOnce(credits, userId, async () => {
      modelCalls++;
      await new Promise((resolve) => setTimeout(resolve, 50));
      return 'done';
    });
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toEqual({ ok: false, reason: 'not_enough_credits', available: 100 });
    expect(modelCalls).toBe(1);
    expect(await balanceOf(credits, userId)).toEqual({ available: 100, held: 0 });
  });
});

describe('refunds: the credits were spent before the money went back', () => {
  // A refund starts at the payment provider. The stand-in can act one out; a real sandbox needs a real refund in Paddle or Stripe.
  it.skipIf(!onStandIn)('the user owes what was spent, cannot generate, and the next purchase pays the debt first', async () => {
    const userId = await newUser(500); // bought a pack of 500
    await credits.withCredits(userId, 400, async () => 'video'); // spent 400
    expect(await creditStatus(credits, userId)).toEqual({ canGenerate: true, available: 100, owes: 0 });

    const res = await fetch(`${process.env.USERCREDITS_BASE_URL}/__stub/refund`, {
      method: 'POST',
      headers: { authorization: `Bearer ${STUB_API_KEY}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
      body: JSON.stringify({ user_id: userId, amount: 500 }),
    });
    expect(res.status).toBe(200);

    expect(await creditStatus(credits, userId)).toEqual({ canGenerate: false, available: 0, owes: 400 });
    expect(await refundsApplied(credits, userId)).toEqual([{ at: expect.any(String), creditsTakenBack: 500, reason: 'refund' }]);
    await expect(credits.withCredits(userId, 10, async () => 'never')).rejects.toThrow();

    await credits.grant({ userId, amount: 500, reason: 'bought another pack' });
    expect(await creditStatus(credits, userId)).toEqual({ canGenerate: true, available: 100, owes: 0 });
  });
});

describe('examples/README.md', () => {
  it('shows every example file word for word, so the page cannot drift from the tested code', () => {
    const dir = fileURLToPath(new URL('../examples/', import.meta.url));
    const readme = readFileSync(`${dir}README.md`, 'utf8').replace(/\r\n/g, '\n');
    const files = readdirSync(dir).filter((name) => name.endsWith('.ts'));
    expect(files.sort()).toEqual(['after-refund.ts', 'concurrent-spends.ts', 'failed-generation.ts', 'install.ts', 'paddle-checkout.ts', 'stripe-checkout.ts', 'with-credits.ts']);
    for (const name of files) {
      const code = readFileSync(`${dir}${name}`, 'utf8').replace(/\r\n/g, '\n').trim();
      expect(readme.includes('```ts\n' + code + '\n```'), `${name} is not in the README as it is in the file`).toBe(true);
    }
  });
});
