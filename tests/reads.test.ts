import { describe, expect, it } from 'vitest';
import { creditsClient, readBalance, readHistory } from '@/lib/credits';
import { newUser } from './helpers';

describe('reading the balance and the history', () => {
  it('shows zero and an empty history for a user who never had credits', async () => {
    const userId = await newUser(0);

    expect(await readBalance(userId)).toEqual({ available: 0, held: 0 });
    expect(await readHistory(userId)).toEqual([]);
  });

  it('shows credits on hold separately while work is running', async () => {
    const userId = await newUser(50);

    const { reservation } = await creditsClient().reserve({ userId, amount: 20 });
    expect(await readBalance(userId)).toEqual({ available: 30, held: 20 });

    await creditsClient().release(reservation.id);
    expect(await readBalance(userId)).toEqual({ available: 50, held: 0 });
  });

  it('lists what happened, newest first', async () => {
    const userId = await newUser(50);
    const { reservation } = await creditsClient().reserve({ userId, amount: 20 });
    await creditsClient().confirm(reservation.id);

    const history = await readHistory(userId);

    expect(history.map((entry) => [entry.type, entry.availableDelta, entry.availableAfter])).toEqual([
      ['confirm', 0, 30], // the hold was charged
      ['reserve', -20, 30], // 20 credits were put on hold
      ['grant', 50, 50], // 50 credits were added
    ]);
    expect(await readHistory(userId, 2)).toHaveLength(2);
  });
});
