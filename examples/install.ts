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
