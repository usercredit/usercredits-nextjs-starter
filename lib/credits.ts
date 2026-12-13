import 'server-only'; // the build fails if this file is ever imported from browser code
import { Credits } from '@usercredits/sdk';

/** What one "Generate" costs. Decide what one credit buys in your app and keep it stable. */
export const GENERATE_COST = 10;

/**
 * The UserCredits client. It holds the secret key, so it only ever runs on the server.
 * Created on demand, so the app still builds when the key is not set yet.
 */
export function creditsClient(): Credits {
  return new Credits({
    apiKey: process.env.USERCREDITS_API_KEY ?? '',
    // Leave USERCREDITS_BASE_URL empty in normal use. It is only for the local stub (see README).
    ...(process.env.USERCREDITS_BASE_URL ? { baseUrl: process.env.USERCREDITS_BASE_URL } : {}),
  });
}

/** How many credits the user can spend right now, and how many are on hold for running work. */
export async function readBalance(userId: string): Promise<{ available: number; held: number }> {
  const { available, held } = await creditsClient().getBalance(userId);
  return { available, held };
}

/** The user's latest credit movements, newest first. */
export async function readHistory(userId: string, limit = 10) {
  const { entries } = await creditsClient().listEntries(userId, { limit });
  return entries;
}
