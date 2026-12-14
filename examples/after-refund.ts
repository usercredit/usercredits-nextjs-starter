import type { Credits } from '@usercredits/sdk';

/**
 * A refund can arrive after the credits were spent. The balance then goes below zero:
 * the user owes credits, and the next purchase pays them off first.
 */
export async function creditStatus(credits: Credits, userId: string): Promise<{ canGenerate: boolean; available: number; owes: number }> {
  const { available } = await credits.getBalance(userId);
  return { canGenerate: available > 0, available: Math.max(0, available), owes: Math.max(0, -available) };
}

/** Every time credits were taken back from this user because of a refund or chargeback, newest first. */
export async function refundsApplied(credits: Credits, userId: string): Promise<Array<{ at: string; creditsTakenBack: number; reason: unknown }>> {
  const { entries } = await credits.listEntries(userId, { limit: 200 });
  return entries
    .filter((e) => e.type === 'clawback')
    .map((e) => ({ at: e.createdAt, creditsTakenBack: -e.availableDelta, reason: e.metadata.reason ?? null }));
}
