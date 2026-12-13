import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/generate/route';
import { GENERATE_COST, readBalance, readHistory } from '@/lib/credits';
import { newUser } from './helpers';

// Supabase Auth is mocked: `session.userId` is who the request's cookies belong to (null = nobody).
const session = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock('next/headers', () => ({ cookies: async () => ({ getAll: () => [], set: () => undefined }) }));
vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({
    auth: {
      getClaims: async () => (session.userId ? { data: { claims: { sub: session.userId } }, error: null } : { data: null, error: null }),
    },
  }),
}));

function generate(body: unknown, idempotencyKey?: string): Promise<Response> {
  return POST(
    new Request('http://localhost/api/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}) },
      body: JSON.stringify(body),
    }),
  );
}
const historyTypes = async (userId: string) => (await readHistory(userId)).map((entry) => entry.type);

describe('POST /api/generate', () => {
  beforeEach(() => {
    session.userId = null;
  });

  it('charges the credits when the AI call succeeds', async () => {
    const userId = (session.userId = await newUser(100));

    const response = await generate({ prompt: 'hello', mode: 'succeed' });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ charged: GENERATE_COST, balance: 100 - GENERATE_COST });
    expect(body.text).toContain('hello');
    expect(await readBalance(userId)).toEqual({ available: 100 - GENERATE_COST, held: 0 });
    expect(await historyTypes(userId)).toEqual(['confirm', 'reserve', 'grant']); // newest first
  });

  it('gives the credits back when the AI call fails', async () => {
    const userId = (session.userId = await newUser(100));

    const response = await generate({ prompt: 'hello', mode: 'fail' });

    expect(response.status).toBe(502);
    expect((await response.json()).error).toBe('generation_failed');
    expect(await readBalance(userId)).toEqual({ available: 100, held: 0 });
    expect(await historyTypes(userId)).toEqual(['release', 'reserve', 'grant']);
  });

  it('answers 402 and spends nothing when the user has too few credits', async () => {
    const userId = (session.userId = await newUser(GENERATE_COST - 1));

    const response = await generate({ prompt: 'hello', mode: 'succeed' });

    expect(response.status).toBe(402);
    expect(await response.json()).toMatchObject({ error: 'not_enough_credits', available: GENERATE_COST - 1, needed: GENERATE_COST });
    expect(await readBalance(userId)).toEqual({ available: GENERATE_COST - 1, held: 0 });
    expect(await historyTypes(userId)).toEqual(['grant']); // nothing was put on hold
  });

  it('answers 402 for a user who never had credits', async () => {
    const userId = (session.userId = await newUser(0));

    const response = await generate({ prompt: 'hello', mode: 'succeed' });

    expect(response.status).toBe(402);
    expect(await response.json()).toMatchObject({ error: 'not_enough_credits', available: 0 });
    expect(await readBalance(userId)).toEqual({ available: 0, held: 0 });
  });

  it('charges once when the same request is sent twice (same Idempotency-Key)', async () => {
    const userId = (session.userId = await newUser(100));
    const key = randomUUID();

    const first = await generate({ prompt: 'hello', mode: 'succeed' }, key);
    const retry = await generate({ prompt: 'hello', mode: 'succeed' }, key);

    expect(first.status).toBe(200);
    expect((await first.json()).charged).toBe(GENERATE_COST);
    expect(retry.status).toBe(409); // recognised as the same request: no second AI call, no second charge
    expect((await retry.json()).error).toBe('duplicate_request');
    expect(await readBalance(userId)).toEqual({ available: 100 - GENERATE_COST, held: 0 });
    expect(await historyTypes(userId)).toEqual(['confirm', 'reserve', 'grant']); // one hold, one charge
  });

  it('does not run or charge a repeated request whose first attempt failed', async () => {
    const userId = (session.userId = await newUser(100));
    const key = randomUUID();

    const first = await generate({ prompt: 'hello', mode: 'fail' }, key);
    const retry = await generate({ prompt: 'hello', mode: 'succeed' }, key);

    expect(first.status).toBe(502);
    expect(retry.status).toBe(409);
    expect(await readBalance(userId)).toEqual({ available: 100, held: 0 });
    expect(await historyTypes(userId)).toEqual(['release', 'reserve', 'grant']);
  });

  it('charges twice for two separate requests', async () => {
    const userId = (session.userId = await newUser(100));

    await generate({ prompt: 'one', mode: 'succeed' }, randomUUID());
    await generate({ prompt: 'two', mode: 'succeed' }, randomUUID());

    expect(await readBalance(userId)).toEqual({ available: 100 - 2 * GENERATE_COST, held: 0 });
  });

  it('refuses a request when nobody is signed in', async () => {
    const response = await generate({ prompt: 'hello', mode: 'succeed' });

    expect(response.status).toBe(401);
    expect((await response.json()).error).toBe('not_signed_in');
  });

  it('refuses an empty prompt without touching the credits', async () => {
    const userId = (session.userId = await newUser(100));

    const response = await generate({ prompt: '   ' });

    expect(response.status).toBe(400);
    expect(await readBalance(userId)).toEqual({ available: 100, held: 0 });
    expect(await historyTypes(userId)).toEqual(['grant']);
  });
});
