/**
 * A pretend AI call, so the starter needs no AI provider. Replace it with your real model call.
 *
 * It waits a moment and then either answers or fails:
 *   "random"  fails about one time in three (like a real provider on a bad day)
 *   "succeed" always answers
 *   "fail"    always fails
 */
export type FakeAiMode = 'random' | 'succeed' | 'fail';

export class FakeAiError extends Error {}

export function parseFakeAiMode(value: unknown): FakeAiMode {
  return value === 'succeed' || value === 'fail' ? value : 'random';
}

export async function fakeAiCall(prompt: string, mode: FakeAiMode = 'random'): Promise<string> {
  await new Promise((resolve) => setTimeout(resolve, 400));
  if (mode === 'fail' || (mode === 'random' && Math.random() < 1 / 3)) {
    throw new FakeAiError('The pretend AI provider timed out.');
  }
  return `Pretend AI answer to: "${prompt}"`;
}
