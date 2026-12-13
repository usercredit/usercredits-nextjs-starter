import { randomUUID } from 'node:crypto';
import { creditsClient } from '@/lib/credits';

/** A brand-new user id, with some credits granted by hand when `credits` is above zero. */
export async function newUser(credits = 0): Promise<string> {
  const userId = `starter-test-${randomUUID()}`;
  if (credits > 0) await creditsClient().grant({ userId, amount: credits, reason: 'starter test' });
  return userId;
}
