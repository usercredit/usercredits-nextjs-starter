import { CreditsError, CreditsUnavailableError, InsufficientCreditsError } from 'usercredits';
import { GENERATE_COST, creditsClient, readBalance } from '@/lib/credits';
import { FakeAiError, fakeAiCall, parseFakeAiMode } from '@/lib/fake-ai';
import { getUser } from '@/lib/supabase/server';

/**
 * POST /api/generate   body: { prompt, mode? }   optional header: Idempotency-Key
 *
 * The paid action. Everything that touches credits happens here, on the server:
 *   1. reserve  put the credits on hold (refused when the user does not have enough)
 *   2. work     run the AI call
 *   3. confirm  charge the hold when the work succeeded, or
 *      release  give the credits back when it failed
 *
 * `withCredits` does steps 1 and 3 around your function. The README shows the same flow step by step.
 */
export async function POST(request: Request) {
  const user = await getUser();
  if (!user) return Response.json({ error: 'not_signed_in', message: 'Sign in first.' }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { prompt?: unknown; mode?: unknown } | null;
  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim().slice(0, 500) : '';
  if (!prompt) return Response.json({ error: 'empty_prompt', message: 'Write a prompt first.' }, { status: 400 });
  const mode = parseFakeAiMode(body?.mode); // demo switch: remove it together with the fake AI

  // The browser sends one key per click. If the same request arrives twice (a retry after a lost
  // answer), the user is charged once.
  const requestKey = request.headers.get('idempotency-key');
  if (requestKey !== null && !/^[A-Za-z0-9_-]{8,64}$/.test(requestKey)) {
    return Response.json({ error: 'bad_idempotency_key', message: 'Idempotency-Key must be 8 to 64 letters, digits, - or _.' }, { status: 400 });
  }

  try {
    let alreadyCharged = false;
    const text = await creditsClient().withCredits(
      user.id,
      GENERATE_COST,
      async (run) => {
        alreadyCharged = run.reservation?.status === 'confirmed'; // a retry of a request that was charged before
        return fakeAiCall(prompt, mode); // <- your real AI call goes here
      },
      {
        ...(requestKey ? { idempotencyKey: `generate:${user.id}:${requestKey}` } : {}),
        metadata: { action: 'generate' },
      },
    );
    const balance = await readBalance(user.id);
    return Response.json({ text, charged: alreadyCharged ? 0 : GENERATE_COST, balance: balance.available });
  } catch (err) {
    if (err instanceof InsufficientCreditsError) {
      // Nothing was reserved and the AI call did not run.
      return Response.json(
        { error: 'not_enough_credits', message: `This costs ${err.requested} credits and you have ${err.available}.`, available: err.available, needed: err.requested },
        { status: 402 },
      );
    }
    if (err instanceof FakeAiError) {
      // The hold was released: the user paid nothing for the failed call.
      return Response.json({ error: 'generation_failed', message: 'The AI call failed. Your credits were given back.' }, { status: 502 });
    }
    if (err instanceof CreditsUnavailableError) {
      // The credits service could not be reached, so the AI call did not run and nothing was charged.
      return Response.json({ error: 'credits_unavailable', message: 'Credits are unavailable right now. Try again in a moment.' }, { status: 503 });
    }
    if (err instanceof CreditsError) {
      // Anything else is a setup problem, for example a missing or wrong USERCREDITS_API_KEY.
      console.error('UserCredits refused the request:', err.message);
      return Response.json({ error: 'credits_setup', message: 'Credits are not set up correctly. See the server log.' }, { status: 500 });
    }
    throw err;
  }
}
