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
