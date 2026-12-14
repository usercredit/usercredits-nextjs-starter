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
