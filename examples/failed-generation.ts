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
