import { CreditsError, CreditsUnavailableError, InsufficientCreditsError, type Credits, type Reservation } from '@usercredits/sdk';
import { GENERATE_COST, creditsClient } from '@/lib/credits';
import { fakeAiCall, parseFakeAiMode } from '@/lib/fake-ai';
import { getUser } from '@/lib/supabase/server';

/**
 * POST /api/generate   body: { prompt, mode? }   optional header: Idempotency-Key
 *
 * The paid action. Everything that touches credits happens here, on the server:
 *   1. reserve  put the credits on hold (refused when the user does not have enough)
 *   2. work     run the AI call
 *   3. confirm  charge the hold when the work succeeded, or
 *      release  give the credits back when it failed
 */
export async function POST(request: Request) {
  const user = await getUser();
  if (!user) return Response.json({ error: 'not_signed_in', message: 'Sign in first.' }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { prompt?: unknown; mode?: unknown } | null;
  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim().slice(0, 500) : '';
  if (!prompt) return Response.json({ error: 'empty_prompt', message: 'Write a prompt first.' }, { status: 400 });
  const mode = parseFakeAiMode(body?.mode); // demo switch: remove it together with the fake AI

  // The browser sends one key per click, so a double click or an automatic retry is recognised as
  // the same request.
  const requestKey = request.headers.get('idempotency-key');
  if (requestKey !== null && !/^[A-Za-z0-9_-]{8,64}$/.test(requestKey)) {
    return Response.json({ error: 'bad_idempotency_key', message: 'Idempotency-Key must be 8 to 64 letters, digits, - or _.' }, { status: 400 });
  }

  // 1. Reserve.
  let credits: Credits;
  let reservation: Reservation;
  try {
    credits = creditsClient();
    const hold = await credits.reserve({
      userId: user.id,
      amount: GENERATE_COST,
      metadata: { action: 'generate' },
      ...(requestKey ? { idempotencyKey: `generate:${user.id}:${requestKey}` } : {}),
    });
    if (hold.replayed) {
      // This key was used before. Never run paid work a second time for the same request.
      return Response.json({ error: 'duplicate_request', message: 'This request was already received. It is charged at most once.' }, { status: 409 });
    }
    reservation = hold.reservation;
  } catch (err) {
    if (err instanceof InsufficientCreditsError) {
      // Nothing is on hold and the AI call does not run.
      return Response.json(
        { error: 'not_enough_credits', message: `This costs ${err.requested} credits and you have ${err.available}.`, available: err.available, needed: err.requested },
        { status: 402 },
      );
    }
    if (err instanceof CreditsUnavailableError) {
      // The credits service cannot be reached: do not work for free.
      return Response.json({ error: 'credits_unavailable', message: 'Credits are unavailable right now. Try again in a moment.' }, { status: 503 });
    }
    if (err instanceof CreditsError) {
      // Anything else is a setup problem, for example a missing or wrong USERCREDITS_API_KEY.
      console.error('UserCredits refused the request:', err.message);
      return Response.json({ error: 'credits_setup', message: 'Credits are not set up correctly. See the server log.' }, { status: 500 });
    }
    throw err;
  }

  // 2. Do the work.
  let text: string;
  try {
    text = await fakeAiCall(prompt, mode); // <- your real AI call goes here
  } catch {
    // 3b. It failed: give the credits back. (If this call fails too, the hold expires by itself.)
    await credits.release(reservation.id).catch(() => undefined);
    return Response.json({ error: 'generation_failed', message: 'The AI call failed. Your credits were given back.' }, { status: 502 });
  }

  // 3a. It worked: charge the hold.
  try {
    const { balance } = await credits.confirm(reservation.id);
    return Response.json({ text, charged: GENERATE_COST, balance: balance.available });
  } catch (err) {
    // Rare: the work is done but the charge could not be recorded. The user keeps the result; the
    // hold expires by itself and the credits return to them.
    console.error('Could not confirm the charge:', err);
    return Response.json({ text, charged: 0, balance: null });
  }
}
